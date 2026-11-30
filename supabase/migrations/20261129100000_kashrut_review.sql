-- The owner's kashrut review (the "כשרות" tab of the owner's dashboard).
--   kashrut_reviews:   one row per product: where it stands in the review.
--   kashrut_sources:   what each source says, with a link, who and when.
--   kashrut_decisions: every decision, kept for good.
-- The nightly price load only adds and updates price_products, so these stay.
-- A confirmed certifier is written as the owner's vote (kosher_votes,
-- by_owner), which product search already reads first. "No source found"
-- writes nothing families can see. Server only (service_role).

create table if not exists public.kashrut_reviews (
  barcode text primary key references public.price_products(barcode) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'manual', 'conflict', 'verified', 'missing', 'free')),
  cert text check (cert is null or length(cert) between 2 and 40),
  chains integer not null default 0,
  families integer not null default 0,
  priority integer not null default 0,
  note text check (note is null or length(note) <= 300),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kashrut_reviews_queue on public.kashrut_reviews (status, priority desc, barcode);

create table if not exists public.kashrut_sources (
  id uuid primary key default gen_random_uuid(),
  barcode text not null references public.price_products(barcode) on delete cascade,
  cert_text text not null check (length(cert_text) between 1 and 80),
  cert text check (cert is null or length(cert) between 2 and 40),
  url text not null check (url ~ '^https?://' and length(url) <= 500),
  issuer text not null check (length(issuer) between 2 and 120),
  kind text not null check (kind in ('authority', 'package', 'maker', 'other')),
  source_date date not null,
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists kashrut_sources_barcode on public.kashrut_sources (barcode, created_at);

create table if not exists public.kashrut_decisions (
  id bigint generated always as identity primary key,
  barcode text not null references public.price_products(barcode) on delete cascade,
  action text not null check (action in ('source', 'verify', 'missing', 'free')),
  status text not null,
  cert text,
  source_id uuid references public.kashrut_sources(id) on delete set null,
  note text check (note is null or length(note) <= 300),
  at timestamptz not null default now()
);
create index if not exists kashrut_decisions_barcode on public.kashrut_decisions (barcode, at);

alter table public.kashrut_reviews enable row level security;
alter table public.kashrut_sources enable row level security;
alter table public.kashrut_decisions enable row level security;
revoke all on table public.kashrut_reviews, public.kashrut_sources, public.kashrut_decisions from public, anon, authenticated;
grant select, insert, update, delete on table public.kashrut_reviews, public.kashrut_sources, public.kashrut_decisions to service_role;

-- After each nightly load: every product not in the review yet joins it,
-- and the order of what still waits is counted again (families who put it
-- on a list first, then how many chains sell it). Returns how many joined.
create or replace function public.kashrut_queue_fill()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_new integer;
begin
  with chains as (
    select o.barcode, count(*)::int as n from public.price_offers o group by o.barcode
  ), fams as (
    select s.barcode, count(distinct s.household_id)::int as n
    from public.shopping_items s where s.barcode is not null group by s.barcode
  )
  insert into public.kashrut_reviews (barcode, chains, families, priority)
  select p.barcode, coalesce(c.n, 0), coalesce(f.n, 0), coalesce(f.n, 0) * 100 + coalesce(c.n, 0)
  from public.price_products p
  left join chains c on c.barcode = p.barcode
  left join fams f on f.barcode = p.barcode
  where not exists (select 1 from public.kashrut_reviews r where r.barcode = p.barcode);
  get diagnostics v_new = row_count;

  with chains as (
    select o.barcode, count(*)::int as n from public.price_offers o group by o.barcode
  ), fams as (
    select s.barcode, count(distinct s.household_id)::int as n
    from public.shopping_items s where s.barcode is not null group by s.barcode
  ), now_ as (
    select r.barcode, coalesce(c.n, 0) as chains, coalesce(f.n, 0) as families
    from public.kashrut_reviews r
    left join chains c on c.barcode = r.barcode
    left join fams f on f.barcode = r.barcode
    where r.status in ('pending', 'manual', 'conflict')
  )
  update public.kashrut_reviews r
  set chains = n.chains, families = n.families, priority = n.families * 100 + n.chains
  from now_ n
  where r.barcode = n.barcode and (r.chains <> n.chains or r.families <> n.families);

  return v_new;
end;
$function$;

revoke all on function public.kashrut_queue_fill() from public, anon, authenticated;
grant execute on function public.kashrut_queue_fill() to service_role;

-- How many products in each status, for the tab's counters.
create or replace function public.kashrut_counts(p_due_before timestamptz)
 returns table(status text, n integer)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select r.status, count(*)::int from public.kashrut_reviews r group by r.status
  union all
  select 'due', count(*)::int from public.kashrut_reviews r where r.status = 'verified' and r.decided_at < p_due_before;
$function$;

revoke all on function public.kashrut_counts(timestamptz) from public, anon, authenticated;
grant execute on function public.kashrut_counts(timestamptz) to service_role;

-- The queue is filled once now, so the tab is not empty until tonight.
select public.kashrut_queue_fill();
