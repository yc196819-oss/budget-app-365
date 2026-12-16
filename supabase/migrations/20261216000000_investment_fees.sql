-- Pension and study funds: the management fees and the monthly deposit, so
-- the app can show what the fees cost. Adds three empty columns; no row
-- changes. The household's existing row policies on investments cover them.
--   fee_deposit      % taken from each deposit (pension law: up to 6)
--   fee_balance      % a year taken from the balance (pension law: up to 0.5)
--   monthly_deposit  shekels a month (employee + employer), from the payslip
alter table public.investments add column if not exists fee_deposit numeric;
alter table public.investments add column if not exists fee_balance numeric;
alter table public.investments add column if not exists monthly_deposit numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'investments_fees_range') then
    alter table public.investments add constraint investments_fees_range check (
      (fee_deposit is null or (fee_deposit >= 0 and fee_deposit <= 10))
      and (fee_balance is null or (fee_balance >= 0 and fee_balance <= 5))
      and (monthly_deposit is null or (monthly_deposit >= 0 and monthly_deposit <= 1000000)));
  end if;
end $$;
