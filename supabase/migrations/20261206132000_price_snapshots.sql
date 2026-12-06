-- I-07 (DED-31): dated store prices, saved by the scheduled job. PTS sections 5 and 10.
-- Depends on 20261206130000 (products, store_products).
--
-- Snapshots are shared data, like the catalog: signed-in users read them, only
-- the server (service role) writes them. Nothing here is per user.

-- When the job last looked this product up, whether or not the store still sold it.
-- Without it a product the store dropped would stay at the head of the queue forever.
alter table public.store_products add column snapshot_checked_at timestamptz;

create table public.price_snapshots (
  id               uuid primary key default gen_random_uuid(),
  store_product_id uuid not null references public.store_products (id) on delete cascade,
  -- Pesos the customer pays. Per kilogram when sold_by_weight, as the adapters return it.
  price            numeric(12, 2) not null check (price > 0),
  -- Price before an offer, when the store shows one.
  list_price       numeric(12, 2) check (list_price is null or list_price > 0),
  sold_by_weight   boolean not null default false,
  in_stock         boolean,
  region_postal_code text not null,
  fetched_at       timestamptz not null default now(),
  -- One snapshot per product, region and UTC day: a retried job run cannot double up,
  -- and pricing a list on the same day cannot either.
  snapshot_date    date generated always as ((fetched_at at time zone 'utc')::date) stored,
  unique (store_product_id, region_postal_code, snapshot_date)
);

comment on table public.price_snapshots is
  'Dated store prices. Signed-in users read; only the server writes.';

-- "Latest price of a product" and "last price of the previous month" (PTS section 10).
create index price_snapshots_product_fetched_idx
  on public.price_snapshots (store_product_id, fetched_at desc);

alter table public.price_snapshots enable row level security;

create policy "price_snapshots: read"
  on public.price_snapshots for select
  to authenticated
  using (true);

revoke all on public.price_snapshots from anon, authenticated;
grant select on public.price_snapshots to authenticated;
grant select, insert on public.price_snapshots to service_role;

-- The queue for the job: store products with a barcode (the only thing the adapters
-- can look up) not checked within `p_older_than`, never-checked first, then oldest.
-- One store at a time so a store that is down cannot hold up the other one.
create function public.store_products_due_for_snapshot(
  p_store      text,
  p_older_than interval,
  p_limit      integer
)
returns table (id uuid, store_product_id text, barcode text)
language sql
stable
set search_path = ''
as $$
  select sp.id, sp.store_product_id, p.barcode
    from public.store_products sp
    join public.products p on p.id = sp.product_id
   where sp.store = p_store
     and p.barcode is not null
     and (sp.snapshot_checked_at is null or sp.snapshot_checked_at < now() - p_older_than)
   order by sp.snapshot_checked_at asc nulls first, sp.id
   limit greatest(p_limit, 0)
$$;

revoke all on function public.store_products_due_for_snapshot(text, interval, integer)
  from public, anon, authenticated;
grant execute on function public.store_products_due_for_snapshot(text, interval, integer)
  to service_role;
