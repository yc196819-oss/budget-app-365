-- feedback_snooze: a request the owner set aside until a day ("למחר"), so it
-- stays aside on every device. It comes back on that day, or earlier when the
-- person writes again after snoozed_at.
-- For the server only: the person who wrote the request never sees it, so it
-- is not a column on feedback (which they can read).

create table if not exists public.feedback_snooze (
  feedback_id uuid primary key references public.feedback(id) on delete cascade,
  until date not null,
  snoozed_at timestamptz not null default now()
);

alter table public.feedback_snooze enable row level security;
revoke all on table public.feedback_snooze from public, anon, authenticated;
