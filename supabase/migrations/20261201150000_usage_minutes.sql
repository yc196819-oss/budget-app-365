-- usage_minutes: how many minutes each person had the app open on screen,
-- per day (Israel time). Only the number of minutes: no screens, no content.
-- The open app sends "still here" once a minute while it is visible; the
-- server counts each as a minute and adds them here every few minutes.
-- For the server only (the owner's dashboard); gone with the account.

create table if not exists public.usage_minutes (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  minutes integer not null default 0 check (minutes >= 0 and minutes <= 1440),
  primary key (user_id, day)
);

alter table public.usage_minutes enable row level security;
revoke all on table public.usage_minutes from public, anon, authenticated;

-- Adds minutes to each (user, day): p_rows is [{"user_id": "...", "day": "2026-12-01", "minutes": 3}, ...].
create or replace function public.usage_add(p_rows jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.usage_minutes as u (user_id, day, minutes)
  select (r->>'user_id')::uuid, (r->>'day')::date, least(1440, greatest(0, (r->>'minutes')::int))
  from jsonb_array_elements(p_rows) r
  where (r->>'minutes')::int > 0
  on conflict (user_id, day) do update set minutes = least(1440, u.minutes + excluded.minutes);
$$;

revoke all on function public.usage_add(jsonb) from public, anon, authenticated;
grant execute on function public.usage_add(jsonb) to service_role;
