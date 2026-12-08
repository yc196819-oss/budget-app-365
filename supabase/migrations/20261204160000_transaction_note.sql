-- A short note on a transaction ("what is this?"), for the other member of
-- the household to see and answer. Adds three empty columns; no row changes.
-- The household's existing row policies on transactions cover them.
alter table public.transactions add column if not exists note text;
alter table public.transactions add column if not exists note_by uuid;
alter table public.transactions add column if not exists note_at timestamp with time zone;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_note_len') then
    alter table public.transactions add constraint transactions_note_len check (note is null or char_length(note) <= 500);
  end if;
end $$;
