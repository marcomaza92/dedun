-- DEV-17 (DED-58): Dino prices sent in by `pnpm sync:prices`.
-- Depends on 20261206130000 (products, list_items, ...).
--
-- Server only: the typed names come from every user's lists, so signed-in users
-- get no access. The app reads it with the service role.

-- What a store answered for one typed name or barcode, the last time it was asked.
create table public.synced_lookups (
  store      text not null check (store in ('dino', 'carrefour')),
  kind       text not null check (kind in ('name', 'barcode')),
  -- A name as typed, lower case with single spaces (like `aliases.normalized_name`),
  -- or the barcode.
  term       text not null check (char_length(term) between 1 and 200),
  -- The store's products in its own order, in the app's `StoreProduct` shape.
  -- Empty means the store sells nothing like it.
  products   jsonb not null check (jsonb_typeof(products) = 'array'),
  fetched_at timestamptz not null,
  primary key (store, kind, term)
);

comment on table public.synced_lookups is
  'Store answers by typed name or barcode, for stores the app cannot ask live. Server only.';

alter table public.synced_lookups enable row level security;
revoke all on public.synced_lookups from anon, authenticated;
grant select, insert, update on public.synced_lookups to service_role;

-- What to ask Dino next: every typed product name, and the barcode of every
-- product somebody chose, pinned or bought (not the whole catalog), unless it was
-- looked up since `p_since`. Never looked up first, then the oldest.
-- It returns no ids and nothing about who typed or chose anything.
-- DEV-19 adds the barcodes that were scanned but not found to `wanted`.
create function public.dino_sync_queue(p_since timestamptz, p_limit integer)
returns table (kind text, term text)
language sql
stable
set search_path = ''
as $$
  with wanted as (
    select 'name' as kind,
           lower(btrim(regexp_replace(i.name, '[\s ]+', ' ', 'g'))) as term
      from public.list_items i
    union
    select 'barcode', p.barcode
      from public.products p
     where p.barcode ~ '^[0-9]{8,14}$'
       and (
         exists (select 1 from public.item_matches m where m.product_id = p.id)
         or exists (select 1 from public.aliases a where a.product_id = p.id)
         or exists (select 1 from public.favorites f where f.product_id = p.id and f.pinned)
         or exists (select 1 from public.purchase_lines l where l.product_id = p.id)
       )
  )
  select w.kind, w.term
    from wanted w
    left join public.synced_lookups s
      on s.store = 'dino' and s.kind = w.kind and s.term = w.term
   where w.term <> ''
     and (s.fetched_at is null or s.fetched_at < p_since)
   order by s.fetched_at asc nulls first, w.kind desc, w.term
   limit greatest(p_limit, 0)
$$;

revoke all on function public.dino_sync_queue(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.dino_sync_queue(timestamptz, integer) to service_role;
