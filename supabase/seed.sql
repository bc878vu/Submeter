-- Sub-Meter Electricity Billing Management System — seed data
-- Future Fashion Pvt Ltd, Lahore
--
-- RUN THIS in the new project's Supabase Dashboard -> SQL Editor -> New query -> Run,
-- AFTER schema.sql. Safe to re-run: every insert is ON CONFLICT DO UPDATE /
-- DO NOTHING, so re-running corrects the rows instead of duplicating them.
--
-- REAL DATA (November 2026, first customer Mr Amir):
--   Customer: Mr Amir, sub-meter No. 021633368, installed 2026-11-19
--   WAPDA Nov 2026: reading 0 -> 127.2 units in 12 days @ Rs 50/unit
--   Generator Nov 2026: 125.6 hrs, 46,323 kWh, 13,980 L diesel, Rs 5,559,504
--   Bill FF-202611-001: full-month estimate, issued 2026-12-03, unpaid
--
-- MATHS CHECK (kept here so nobody "fixes" a correct number):
--   127.2 units / 12 days = 10.6/day; 10.6 x 30 days = 318.0 full-month units.
--   Generator share: 125.6 hrs / 720 hrs in November = 17.4444%.
--   318.0 x 17.4444% = 55.4733 gen units -> shown rounded as 55.47.
--   318.0 - 55.4733 = 262.5267 WAPDA units -> shown rounded as 262.53.
--   Charges use the UNROUNDED split, so:
--     gen charges   = 55.4733 x 120.02 = Rs 6,657.91
--     WAPDA charges = 262.5267 x 50    = Rs 13,126.33
--       (NOT 262.53 x 50 = 13,126.50 — the 17-paisa gap is rounding only.)
--   Total = 6,657.91 + 13,126.33 = Rs 19,784.24; blended = 19,784.24 / 318 = Rs 62.21/unit.

-- ---------- 1. Customer: Mr Amir ----------
insert into public.customers (name, company, contact, meter_no, install_date, address, custom_rate)
values ('Mr Amir', 'Future Fashion Pvt Ltd', null, '021633368', '2026-11-19', null, null)
on conflict (meter_no) do update set
  name = excluded.name,
  company = excluded.company,
  install_date = excluded.install_date;

-- ---------- 2. WAPDA record: November 2026 ----------
insert into public.wapda_records (month, prev_reading, curr_reading, rate_per_unit, install_date, reading_date)
values ('2026-11', 0, 127.2, 50, '2026-11-19', '2026-12-01')
on conflict (month) do update set
  prev_reading = excluded.prev_reading,
  curr_reading = excluded.curr_reading,
  rate_per_unit = excluded.rate_per_unit,
  install_date = excluded.install_date,
  reading_date = excluded.reading_date;

-- ---------- 3. Generator record: November 2026 ----------
insert into public.generator_records (month, running_hours, kwh_units, fuel_liters, diesel_cost, other_costs)
values ('2026-11', 125.6, 46323, 13980, 5559504, 0)
on conflict (month) do update set
  running_hours = excluded.running_hours,
  kwh_units = excluded.kwh_units,
  fuel_liters = excluded.fuel_liters,
  diesel_cost = excluded.diesel_cost,
  other_costs = excluded.other_costs;

-- ---------- 4. Bill FF-202611-001: Mr Amir, November 2026 ----------
-- customer_id is looked up by meter number, so this works on any fresh project.
insert into public.bills (
  bill_no, customer_id, month, issue_date, status,
  prev_reading, curr_reading,
  period_start, period_end, period_days, period_units,
  units, is_estimated,
  wapda_units, wapda_rate, wapda_charges,
  gen_units, gen_hours, gen_rate, gen_charges,
  elec_charges, blended_rate,
  additional_charges, prev_balance, amount_paid, remaining, net_payable
) values (
  'FF-202611-001',
  (select id from public.customers where meter_no = '021633368'),
  '2026-11', '2026-12-03', 'unpaid',
  0, 127.2,
  '2026-11-19', '2026-12-01', 12, 127.2,
  318.0, true,
  262.53, 50, 13126.33,
  55.47, 125.6, 120.02, 6657.91,
  19784.24, 62.21,
  0, 0, 0, 19784.24, 19784.24
)
on conflict (bill_no) do update set
  customer_id = excluded.customer_id,
  month = excluded.month,
  issue_date = excluded.issue_date,
  status = excluded.status,
  prev_reading = excluded.prev_reading,
  curr_reading = excluded.curr_reading,
  period_start = excluded.period_start,
  period_end = excluded.period_end,
  period_days = excluded.period_days,
  period_units = excluded.period_units,
  units = excluded.units,
  is_estimated = excluded.is_estimated,
  wapda_units = excluded.wapda_units,
  wapda_rate = excluded.wapda_rate,
  wapda_charges = excluded.wapda_charges,
  gen_units = excluded.gen_units,
  gen_hours = excluded.gen_hours,
  gen_rate = excluded.gen_rate,
  gen_charges = excluded.gen_charges,
  elec_charges = excluded.elec_charges,
  blended_rate = excluded.blended_rate,
  additional_charges = excluded.additional_charges,
  prev_balance = excluded.prev_balance,
  amount_paid = excluded.amount_paid,
  remaining = excluded.remaining,
  net_payable = excluded.net_payable;

-- ---------- 5. Quick check (shows in the SQL Editor results) ----------
-- After running, you should see 1 customer, 1 WAPDA row, 1 generator row, 1 bill.
select 'customers' as table_name, count(*) as rows from public.customers
union all
select 'wapda_records', count(*) from public.wapda_records
union all
select 'generator_records', count(*) from public.generator_records
union all
select 'month_rates', count(*) from public.month_rates
union all
select 'bills', count(*) from public.bills
union all
select 'payments', count(*) from public.payments;
