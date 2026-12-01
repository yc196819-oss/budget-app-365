-- feedback_drafts: the owner's unsent answer to a request, kept so it waits
-- in the reply box (from another device too) until the owner sends it.
-- For the server only: the person who wrote the request must never see a
-- draft, so it is not a column on feedback (which they can read).

create table if not exists public.feedback_drafts (
  feedback_id uuid primary key references public.feedback(id) on delete cascade,
  text text not null check (char_length(text) <= 2000),
  updated_at timestamptz not null default now()
);

alter table public.feedback_drafts enable row level security;
revoke all on table public.feedback_drafts from public, anon, authenticated;
