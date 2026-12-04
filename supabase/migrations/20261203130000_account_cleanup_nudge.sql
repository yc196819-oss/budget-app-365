-- Accounts with data that nobody uses: the nightly cleanup sends a reminder
-- after 3 months and remembers when (server/cleanup.js dataPlan).
-- Adds one empty column; no row changes.
alter table public.account_cleanup add column if not exists nudged_at timestamp with time zone;
