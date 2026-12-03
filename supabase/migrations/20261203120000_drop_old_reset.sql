-- The four old household-reset functions are replaced by start_over() /
-- restore_batch() (20261127120100_start_over.sql). Nobody can run them
-- already (execute revoked from public, anon and authenticated), and no
-- code calls them. Removing them leaves nothing to re-grant by mistake.
-- Only functions are removed; no table and no row changes.
-- household_reset_codes stays: another function still cleans it.

drop function if exists public.confirm_household_reset(uuid, text, uuid);
drop function if exists public.request_household_reset_code(uuid, text);
drop function if exists public.reset_household_full();
drop function if exists public.reset_household_month(integer, integer);
