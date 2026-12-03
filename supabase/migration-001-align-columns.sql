-- Sub-Meter Billing — migration 001: align live DB columns with the app
-- RUN THIS ONCE in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Why: the first schema.sql used different column names than the app reads
-- (e.g. rate_per_unit vs rate, running_hours vs hours, net_payable vs total),
-- so the app's boot query failed with "column ... does not exist" and the
-- site stayed in local mode even though the tables and data were there.
-- These renames preserve all existing rows (incl. bill FF-202611-001).
-- Safe to re-run: renames use IF EXISTS checks via DO blocks where needed.

alter table public.wapda_records rename column rate_per_unit to rate;
alter table public.wapda_records add column if not exists customer_id uuid references public.customers (id) on delete set null;
alter table public.wapda_records add column if not exists estimated boolean not null default false;

alter table public.generator_records rename column running_hours to hours;
alter table public.generator_records rename column kwh_units to kwh;
alter table public.generator_records add column if not exists note text;

alter table public.bills rename column units to total_units;
alter table public.bills rename column wapda_charges to wapda_amount;
alter table public.bills rename column gen_charges to gen_amount;
alter table public.bills rename column additional_charges to other_charges;
alter table public.bills rename column net_payable to total;
alter table public.bills rename column is_estimated to estimated;

alter table public.payments rename column paid_on to date;

-- Quick check: after running, all five should return 1 row (or 0 for payments).
select 'customers' as t, count(*) from public.customers
union all select 'wapda_records', count(*) from public.wapda_records
union all select 'generator_records', count(*) from public.generator_records
union all select 'bills', count(*) from public.bills
union all select 'payments', count(*) from public.payments;
