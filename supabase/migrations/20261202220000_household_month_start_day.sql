-- The day the household's budget month starts (1 = the calendar month).
-- With 10, "this month" on 1.12 is 10.11 to 9.12: "left to spend" and the
-- month's pace count from that day. 1 to 28, so every month has that day.
alter table public.households add column if not exists month_start_day smallint default 1 not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'households_month_start_day_check') then
    alter table public.households add constraint households_month_start_day_check check (month_start_day between 1 and 28);
  end if;
end $$;
