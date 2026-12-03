-- Sub-Meter Electricity Billing Management System — schema
-- Future Fashion Pvt Ltd, Lahore
-- NEW Supabase project (suggested name: future-fashion-billing).
-- Do NOT run this in the Easy Khata project (bewx).
--
-- RUN THIS in the new project's Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Run schema.sql FIRST, then seed.sql.
-- Safe to re-run: every table/policy is created IF NOT EXISTS / DROP-IF-EXISTS first.
--
-- SECURITY MODEL (mirrors Easy Khata style, adapted for a no-login app):
-- * RLS is ENABLED on every table.
-- * The anon (public) key gets select/insert/update/delete with using (true).
--   The app has no login, so access control is UI-level gating only —
--   exactly like the app's local data today. Anyone holding the anon key
--   can read/write these tables, so NEVER put the service_role key in the
--   repo, in config.js, or anywhere client-side. The service_role key
--   bypasses RLS entirely and must stay in the Supabase dashboard only.
-- * If login/admin gating is added later, replace the `using (true)`
--   policies with auth.uid() checks (see easy-khata.sql for that pattern).

-- ================= 1. customers =================
-- One row per sub-meter customer. meter_no is unique: one meter, one customer.
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,                       -- e.g. 'Mr Amir'
  company text,                             -- e.g. shop / business name, if any
  contact text,                             -- phone number
  meter_no text not null unique,            -- e.g. '021633368'
  install_date date,                        -- meter install date
  address text,
  custom_rate numeric(10, 2),               -- per-unit rate override; null = use month rate
  created_at timestamptz not null default now()
);
comment on table public.customers is 'Sub-meter customers (one row per meter).';

-- ================= 2. wapda_records =================
-- One WAPDA meter reading per month (building main meter).
-- units / cost / daily average are computed in the APP, not stored here,
-- so the app's billing maths stays the single source of truth.
create table if not exists public.wapda_records (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete set null,
  month text not null unique,               -- 'YYYY-MM', e.g. '2026-11'
  prev_reading numeric(12, 2) not null default 0,
  curr_reading numeric(12, 2) not null,
  rate numeric(10, 2) not null default 50,  -- Rs per unit
  install_date date,                        -- meter install date (period start)
  reading_date date,                        -- date the reading was taken
  estimated boolean not null default false, -- true when the reading is estimated
  created_at timestamptz not null default now(),
  constraint wapda_month_format check (month ~ '^\d{4}-\d{2}$'),
  constraint wapda_reading_order check (curr_reading >= prev_reading)
);
comment on table public.wapda_records is 'Monthly WAPDA main-meter readings. Units/cost/daily-average are computed in the app.';

-- ================= 3. generator_records =================
-- One generator log per month (shared generator for the building).
create table if not exists public.generator_records (
  id uuid primary key default gen_random_uuid(),
  month text not null unique,               -- 'YYYY-MM', e.g. '2026-11'
  hours numeric(10, 2) not null default 0,  -- hours run in the month
  kwh numeric(12, 2) not null default 0,      -- total kWh generated
  fuel_liters numeric(12, 2) not null default 0,    -- diesel consumed (litres)
  diesel_cost numeric(14, 2) not null default 0,    -- Rs spent on diesel
  other_costs numeric(14, 2) not null default 0,    -- oil / maintenance / other Rs
  note text,
  created_at timestamptz not null default now(),
  constraint generator_month_format check (month ~ '^\d{4}-\d{2}$')
);
comment on table public.generator_records is 'Monthly generator running log (hours, kWh, fuel, cost).';

-- ================= 4. month_rates =================
-- Optional manual blended-rate override for a month.
-- If a row exists with manual_rate set, the app uses it instead of the
-- computed WAPDA+generator blended rate for that month.
create table if not exists public.month_rates (
  id uuid primary key default gen_random_uuid(),
  month text not null unique,               -- 'YYYY-MM', e.g. '2026-11'
  manual_rate numeric(10, 2),               -- null = no override, use computed rate
  created_at timestamptz not null default now(),
  constraint month_rates_format check (month ~ '^\d{4}-\d{2}$')
);
comment on table public.month_rates is 'Optional manual per-unit rate override per month (null = use computed blended rate).';

-- ================= 5. bills =================
-- One bill per customer per month. bill_no is unique: 'FF-YYYYMM-###'.
-- All money fields are Rs; all unit fields are kWh units.
create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  bill_no text not null unique,             -- e.g. 'FF-202611-001'
  customer_id uuid not null references public.customers (id) on delete cascade,
  month text not null,                      -- 'YYYY-MM', e.g. '2026-11'
  issue_date date not null default current_date,
  status text not null default 'unpaid',    -- 'unpaid' | 'partial' | 'paid'
  prev_reading numeric(12, 2) not null default 0,
  curr_reading numeric(12, 2) not null default 0,
  period_start date,                        -- billing period start
  period_end date,                          -- billing period end
  period_days integer,                      -- days in the period
  period_units numeric(12, 2),              -- units actually read in the period
  total_units numeric(12, 2),               -- full-month units (estimated if partial period)
  estimated boolean not null default false,  -- true when units are projected to a full month
  wapda_units numeric(12, 2),               -- units charged at WAPDA rate
  wapda_rate numeric(10, 2),                -- Rs per WAPDA unit
  wapda_amount numeric(14, 2),              -- Rs
  gen_units numeric(12, 2),                 -- units charged at generator rate
  gen_hours numeric(10, 2),                 -- generator hours in the month
  gen_rate numeric(10, 2),                  -- Rs per generator unit
  gen_amount numeric(14, 2),                -- Rs
  elec_charges numeric(14, 2),              -- wapda_amount + gen_amount (Rs)
  blended_rate numeric(10, 2),              -- elec_charges / total_units (Rs per unit)
  other_charges numeric(14, 2) not null default 0, -- extra charges, Rs
  prev_balance numeric(14, 2) not null default 0,       -- carried forward, Rs
  amount_paid numeric(14, 2) not null default 0,        -- paid against this bill, Rs
  remaining numeric(14, 2),                 -- total - amount_paid, Rs
  total numeric(14, 2),                     -- elec_charges + other_charges + prev_balance, Rs
  created_at timestamptz not null default now(),
  constraint bills_month_format check (month ~ '^\d{4}-\d{2}$'),
  constraint bills_status_valid check (status in ('unpaid', 'partial', 'paid')),
  constraint bills_reading_order check (curr_reading >= prev_reading)
);
comment on table public.bills is 'Monthly bills per customer. All maths is computed in the app and stored here as the issued record.';

-- ================= 6. payments =================
-- Payments received against a bill. Deleting a bill deletes its payments.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills (id) on delete cascade,
  amount numeric(14, 2) not null,
  date date not null default current_date,
  method text,                              -- e.g. 'Cash', 'Bank Transfer', 'JazzCash', 'Easypaisa'
  note text,
  created_at timestamptz not null default now(),
  constraint payments_amount_positive check (amount > 0)
);
comment on table public.payments is 'Payments received against bills.';

-- ================= Indexes =================
-- Bill lookup by customer + month (the app's main query).
create index if not exists idx_bills_customer_month on public.bills (customer_id, month);
-- bill_no lookup: already covered by the UNIQUE constraint's index;
-- no second index needed.
create index if not exists idx_wapda_month on public.wapda_records (month);
create index if not exists idx_generator_month on public.generator_records (month);
create index if not exists idx_month_rates_month on public.month_rates (month);
create index if not exists idx_payments_bill on public.payments (bill_id);

-- ================= Row Level Security =================
-- Easy Khata style: RLS on, then one policy per action, DROP-IF-EXISTS
-- first so re-runs are safe. `to anon` + using (true): the app has no
-- login, so the anon key may read/write; gating lives in the app UI.
-- NEVER add a service_role policy here and NEVER ship the service_role key.
alter table public.customers enable row level security;
alter table public.wapda_records enable row level security;
alter table public.generator_records enable row level security;
alter table public.month_rates enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;

-- customers
drop policy if exists "customers_select_anon" on public.customers;
create policy "customers_select_anon" on public.customers
  for select to anon using (true);
drop policy if exists "customers_insert_anon" on public.customers;
create policy "customers_insert_anon" on public.customers
  for insert to anon with check (true);
drop policy if exists "customers_update_anon" on public.customers;
create policy "customers_update_anon" on public.customers
  for update to anon using (true) with check (true);
drop policy if exists "customers_delete_anon" on public.customers;
create policy "customers_delete_anon" on public.customers
  for delete to anon using (true);

-- wapda_records
drop policy if exists "wapda_records_select_anon" on public.wapda_records;
create policy "wapda_records_select_anon" on public.wapda_records
  for select to anon using (true);
drop policy if exists "wapda_records_insert_anon" on public.wapda_records;
create policy "wapda_records_insert_anon" on public.wapda_records
  for insert to anon with check (true);
drop policy if exists "wapda_records_update_anon" on public.wapda_records;
create policy "wapda_records_update_anon" on public.wapda_records
  for update to anon using (true) with check (true);
drop policy if exists "wapda_records_delete_anon" on public.wapda_records;
create policy "wapda_records_delete_anon" on public.wapda_records
  for delete to anon using (true);

-- generator_records
drop policy if exists "generator_records_select_anon" on public.generator_records;
create policy "generator_records_select_anon" on public.generator_records
  for select to anon using (true);
drop policy if exists "generator_records_insert_anon" on public.generator_records;
create policy "generator_records_insert_anon" on public.generator_records
  for insert to anon with check (true);
drop policy if exists "generator_records_update_anon" on public.generator_records;
create policy "generator_records_update_anon" on public.generator_records
  for update to anon using (true) with check (true);
drop policy if exists "generator_records_delete_anon" on public.generator_records;
create policy "generator_records_delete_anon" on public.generator_records
  for delete to anon using (true);

-- month_rates
drop policy if exists "month_rates_select_anon" on public.month_rates;
create policy "month_rates_select_anon" on public.month_rates
  for select to anon using (true);
drop policy if exists "month_rates_insert_anon" on public.month_rates;
create policy "month_rates_insert_anon" on public.month_rates
  for insert to anon with check (true);
drop policy if exists "month_rates_update_anon" on public.month_rates;
create policy "month_rates_update_anon" on public.month_rates
  for update to anon using (true) with check (true);
drop policy if exists "month_rates_delete_anon" on public.month_rates;
create policy "month_rates_delete_anon" on public.month_rates
  for delete to anon using (true);

-- bills
drop policy if exists "bills_select_anon" on public.bills;
create policy "bills_select_anon" on public.bills
  for select to anon using (true);
drop policy if exists "bills_insert_anon" on public.bills;
create policy "bills_insert_anon" on public.bills
  for insert to anon with check (true);
drop policy if exists "bills_update_anon" on public.bills;
create policy "bills_update_anon" on public.bills
  for update to anon using (true) with check (true);
drop policy if exists "bills_delete_anon" on public.bills;
create policy "bills_delete_anon" on public.bills
  for delete to anon using (true);

-- payments
drop policy if exists "payments_select_anon" on public.payments;
create policy "payments_select_anon" on public.payments
  for select to anon using (true);
drop policy if exists "payments_insert_anon" on public.payments;
create policy "payments_insert_anon" on public.payments
  for insert to anon with check (true);
drop policy if exists "payments_update_anon" on public.payments;
create policy "payments_update_anon" on public.payments
  for update to anon using (true) with check (true);
drop policy if exists "payments_delete_anon" on public.payments;
create policy "payments_delete_anon" on public.payments
  for delete to anon using (true);

-- ---------- 8. Grants for the API roles (FIX 2026-12-03) ----------
-- RLS policies alone are not enough: PostgREST runs as `anon`, so the
-- tables also need plain GRANTs, otherwise every API call fails with
-- 401 "permission denied for table ...". Grant all four operations to
-- both API roles (anon + authenticated).
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
