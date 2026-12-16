-- Pension funds: the year the saver plans to retire, so the app can show
-- roughly what the fund will hold then and the monthly pension it may pay.
-- Adds one empty column; no row changes. The household's existing row
-- policies on investments cover it.
alter table public.investments add column if not exists retire_year smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'investments_retire_year_range') then
    alter table public.investments add constraint investments_retire_year_range check (
      retire_year is null or (retire_year >= 2000 and retire_year <= 2100));
  end if;
end $$;
