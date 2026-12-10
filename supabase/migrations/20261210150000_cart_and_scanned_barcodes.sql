-- DEV-19 (DED-61): the cart filled by scanning barcodes, and the barcodes Dino
-- has to be asked about.
-- Depends on 20261206130000 (lists, list_items, purchases) and
-- 20261210140000_synced_lookups.sql (synced_lookups, dino_sync_queue).

-- ---------------------------------------------------------------------------
-- cart_lines: what is in the cart while shopping, with the price on the shelf.
-- Personal data: a line belongs to whoever owns its list. The prices typed here
-- never reach the shared catalog.
-- ---------------------------------------------------------------------------
create table public.cart_lines (
  id         uuid primary key default gen_random_uuid(),
  list_id    uuid not null references public.lists (id) on delete cascade,
  -- Null: in the cart, but not on the list. At most one line per list item.
  item_id    uuid unique references public.list_items (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 200),
  barcode    text check (barcode is null or barcode ~ '^[0-9]{8,14}$'),
  store      text not null check (store in ('dino', 'carrefour')),
  quantity   numeric(10, 3) not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0), -- on the shelf
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.cart_lines is
  'What is in the cart while shopping. Emptied when the list is recorded as a purchase.';

create index cart_lines_list_id_idx on public.cart_lines (list_id);

alter table public.cart_lines enable row level security;

-- `exists (select 1 from lists ...)` is filtered by the policies on lists, so a
-- line is the user's only when its list is. A line cannot point at an item of
-- another list.
create policy "cart_lines: read own"
  on public.cart_lines for select
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id));

create policy "cart_lines: insert own"
  on public.cart_lines for insert
  to authenticated
  with check (
    exists (select 1 from public.lists l where l.id = list_id)
    and (
      item_id is null
      or exists (
        select 1 from public.list_items i
        where i.id = item_id and i.list_id = cart_lines.list_id
      )
    )
  );

create policy "cart_lines: update own"
  on public.cart_lines for update
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id))
  with check (exists (select 1 from public.lists l where l.id = list_id));

create policy "cart_lines: delete own"
  on public.cart_lines for delete
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id));

revoke all on public.cart_lines from anon, authenticated;
grant select, delete on public.cart_lines to authenticated;
grant insert (list_id, item_id, name, barcode, store, quantity, unit_price)
  on public.cart_lines to authenticated;
-- Which list and item a line is for can never be rewritten.
grant update (name, barcode, store, quantity, unit_price) on public.cart_lines to authenticated;

create trigger cart_lines_set_updated_at
  before update on public.cart_lines
  for each row execute function public.set_updated_at();

-- Recording a list as purchased empties its cart, in the same transaction, so
-- the next shop starts clean. `security invoker`: only the caller's own lines.
create function public.empty_cart_after_purchase()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.cart_lines where list_id = new.source_list_id;
  return new;
end;
$$;

create trigger purchases_empty_cart
  after insert on public.purchases
  for each row
  when (new.source_list_id is not null)
  execute function public.empty_cart_after_purchase();

-- ---------------------------------------------------------------------------
-- scanned_barcodes: scanned in a store with no known Dino price. Server only,
-- like synced_lookups; it says nothing about who scanned.
-- ---------------------------------------------------------------------------
create table public.scanned_barcodes (
  barcode      text primary key check (barcode ~ '^[0-9]{8,14}$'),
  requested_at timestamptz not null default now()
);

comment on table public.scanned_barcodes is
  'Barcodes waiting for a Dino price from `pnpm sync:prices`. Server only.';

alter table public.scanned_barcodes enable row level security;
revoke all on public.scanned_barcodes from anon, authenticated;
grant select, insert, update, delete on public.scanned_barcodes to service_role;

-- Same queue as before, plus the scanned barcodes not looked up since they were
-- last asked for. Same signature, so its grants stay.
create or replace function public.dino_sync_queue(p_since timestamptz, p_limit integer)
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
    union
    select 'barcode', b.barcode
      from public.scanned_barcodes b
     where not exists (
       select 1 from public.synced_lookups done
        where done.store = 'dino' and done.kind = 'barcode' and done.term = b.barcode
          and done.fetched_at >= b.requested_at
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
