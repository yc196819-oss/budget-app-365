-- The weekly summary by email for families (opt-in, like the monthly one).
-- Adds one column with a default; no row changes.
alter table public.mail_prefs add column if not exists weekly boolean not null default false;
