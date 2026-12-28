-- whatsapp_links: a person's phone linked to the app's WhatsApp number, so
-- what they write there ("קפה 18", "לקנות חלב") reaches their household.
-- For the server only: the app reads and writes it through /api/whatsapp/*.
--
-- A row starts as a code (only its sha256, valid 15 minutes). When the code
-- is sent from WhatsApp the row gets the phone: never the number itself,
-- only a keyed hash (HMAC with the server's WHATSAPP_PHONE_KEY) and its last
-- 4 digits, to show "the number ending in 1234". "נתק" or the app sets
-- revoked_at. One phone is linked to one account at a time.

create table if not exists public.whatsapp_links (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text,
  code_expires_at timestamptz,
  phone_hash text,
  phone_last4 text check (phone_last4 is null or phone_last4 ~ '^[0-9]{1,4}$'),
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create unique index if not exists whatsapp_links_phone on public.whatsapp_links (phone_hash) where phone_hash is not null and revoked_at is null;
create index if not exists whatsapp_links_code on public.whatsapp_links (code_hash) where code_hash is not null and revoked_at is null;
create index if not exists whatsapp_links_owner on public.whatsapp_links (household_id, user_id);

alter table public.whatsapp_links enable row level security;
revoke all on table public.whatsapp_links from public, anon, authenticated;
grant all on table public.whatsapp_links to service_role;
