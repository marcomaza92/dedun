-- I-06 (DED-14): lists, purchases and the tables around them.
-- PTS section 5. Depends on 20261206120000 (public.set_updated_at, profiles).
--
-- Access rules, in short:
--   * Personal tables carry `owner_id`; a user reads and writes only their own rows.
--   * Child tables (list_items, item_matches, allocations, purchase_lines) have no
--     owner column; their policies ask the parent table, which is itself filtered
--     by row-level security, so ownership is inherited.
--   * Shared tables (products, store_products) are readable by every signed-in
--     user and written only by the server with the service role (which bypasses RLS).
--   * Measures and season rules mix built-in rows (owner_id is null, read-only for
--     clients) with the user's own rows.
--   * Clients get explicit column grants: ids of parents, owners and `version`
--     can never be rewritten from the client.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Optimistic concurrency: every update bumps `version`. A client edits with
-- `update ... where id = $1 and version = $2` and treats zero rows as a conflict.
create function public.bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version = old.version + 1;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- products, store_products (shared catalog; price_snapshots come with I-07)
-- Minimal here because matches, aliases, events and favorites point at them.
-- ---------------------------------------------------------------------------
create table public.products (
  id             uuid primary key default gen_random_uuid(),
  barcode        text unique,
  name           text not null,
  brand          text,
  category       text,
  content_amount numeric(12, 3) check (content_amount is null or content_amount > 0),
  content_unit   text check (content_unit is null or content_unit in ('g', 'ml', 'unit', 'm')),
  pack_count     integer not null default 1 check (pack_count >= 1),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint products_content_pair
    check ((content_amount is null) = (content_unit is null))
);

comment on table public.products is
  'Shared product catalog. Signed-in users read; only the server writes.';

create table public.store_products (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null references public.products (id) on delete cascade,
  store            text not null check (store in ('dino', 'carrefour')),
  store_product_id text not null,
  url              text,
  created_at       timestamptz not null default now(),
  unique (store, store_product_id)
);

create index store_products_product_id_idx on public.store_products (product_id);

alter table public.products enable row level security;
alter table public.store_products enable row level security;

create policy "products: read"
  on public.products for select
  to authenticated
  using (true);

create policy "store_products: read"
  on public.store_products for select
  to authenticated
  using (true);

revoke all on public.products, public.store_products from anon, authenticated;
grant select on public.products, public.store_products to authenticated;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- measures (owner_id null = built-in)
-- ---------------------------------------------------------------------------
create table public.measures (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  kind       text not null check (kind in ('fixed', 'container')),
  amount     numeric(12, 3),
  base_unit  text check (base_unit is null or base_unit in ('g', 'ml', 'unit', 'm')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Fixed: exactly that content. Container: whatever the chosen product holds.
  constraint measures_kind_shape check (
    (kind = 'fixed' and amount > 0 and base_unit is not null)
    or (kind = 'container' and amount is null and base_unit is null)
  )
);

comment on table public.measures is
  'What one purchase unit is. owner_id null marks built-in measures, read-only for clients.';

create unique index measures_owner_name_key
  on public.measures (coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index measures_owner_id_idx on public.measures (owner_id);

alter table public.measures enable row level security;

create policy "measures: read built-in and own"
  on public.measures for select
  to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));

create policy "measures: insert own"
  on public.measures for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy "measures: update own"
  on public.measures for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "measures: delete own"
  on public.measures for delete
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.measures from anon, authenticated;
grant select on public.measures to authenticated;
grant insert (owner_id, name, kind, amount, base_unit) on public.measures to authenticated;
grant update (name, kind, amount, base_unit) on public.measures to authenticated;
grant delete on public.measures to authenticated;

create trigger measures_set_updated_at
  before update on public.measures
  for each row execute function public.set_updated_at();

-- Built-in measures (assumption recorded in DECISIONS.md).
insert into public.measures (owner_id, name, kind, amount, base_unit)
select null, v.name, v.kind, v.amount, v.base_unit
from (values
  ('Unidad',  'fixed',     1::numeric,  'unit'),
  ('Docena',  'fixed',     12::numeric, 'unit'),
  ('Maple',   'fixed',     30::numeric, 'unit'),
  ('Paquete', 'container', null,        null),
  ('Botella', 'container', null,        null),
  ('Pack',    'container', null,        null)
) as v (name, kind, amount, base_unit)
where not exists (
  select 1 from public.measures m
  where m.owner_id is null and lower(m.name) = lower(v.name)
);

-- ---------------------------------------------------------------------------
-- lists, list_items
-- ---------------------------------------------------------------------------
create table public.lists (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  status     text not null default 'active' check (status in ('active', 'purchased', 'archived')),
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.lists is
  'Editable shopping lists. Marking one as purchased copies it into purchases; history never reads lists.';

create index lists_owner_updated_idx on public.lists (owner_id, updated_at desc);

create table public.list_items (
  id           uuid primary key default gen_random_uuid(),
  list_id      uuid not null references public.lists (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  category     text,
  quantity     numeric(10, 3) not null default 1 check (quantity > 0),
  measure_id   uuid references public.measures (id) on delete set null,
  unit_price   numeric(12, 2) check (unit_price is null or unit_price >= 0), -- manual price
  match_status text not null default 'needs_choice'
               check (match_status in ('matched', 'needs_choice', 'not_found', 'skipped')),
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index list_items_list_id_idx on public.list_items (list_id);
create index list_items_measure_id_idx on public.list_items (measure_id);

alter table public.lists enable row level security;
alter table public.list_items enable row level security;

create policy "lists: read own"
  on public.lists for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "lists: insert own"
  on public.lists for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy "lists: update own"
  on public.lists for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "lists: delete own"
  on public.lists for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- `exists (select 1 from lists ...)` is itself filtered by the policies above,
-- so an item belongs to the user only when its list does. The measure check
-- stops an item from pointing at someone else's custom measure.
create policy "list_items: read own"
  on public.list_items for select
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id));

create policy "list_items: insert own"
  on public.list_items for insert
  to authenticated
  with check (
    exists (select 1 from public.lists l where l.id = list_id)
    and (measure_id is null or exists (select 1 from public.measures m where m.id = measure_id))
  );

create policy "list_items: update own"
  on public.list_items for update
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id))
  with check (
    exists (select 1 from public.lists l where l.id = list_id)
    and (measure_id is null or exists (select 1 from public.measures m where m.id = measure_id))
  );

create policy "list_items: delete own"
  on public.list_items for delete
  to authenticated
  using (exists (select 1 from public.lists l where l.id = list_id));

revoke all on public.lists, public.list_items from anon, authenticated;
grant select, delete on public.lists, public.list_items to authenticated;
grant insert (id, owner_id, name, status) on public.lists to authenticated;
grant update (name, status) on public.lists to authenticated;
grant insert (id, list_id, name, category, quantity, measure_id, unit_price, match_status)
  on public.list_items to authenticated;
grant update (name, category, quantity, measure_id, unit_price, match_status)
  on public.list_items to authenticated;

create trigger lists_bump_version
  before update on public.lists
  for each row execute function public.bump_version();
create trigger lists_set_updated_at
  before update on public.lists
  for each row execute function public.set_updated_at();
create trigger list_items_bump_version
  before update on public.list_items
  for each row execute function public.bump_version();
create trigger list_items_set_updated_at
  before update on public.list_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- item_matches
-- ---------------------------------------------------------------------------
create table public.item_matches (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.list_items (id) on delete cascade,
  store      text not null check (store in ('dino', 'carrefour')),
  product_id uuid not null references public.products (id) on delete cascade,
  chosen_by  text not null check (chosen_by in ('user', 'auto')),
  created_at timestamptz not null default now(),
  unique (item_id, store)
);

create index item_matches_product_id_idx on public.item_matches (product_id);

alter table public.item_matches enable row level security;

create policy "item_matches: read own"
  on public.item_matches for select
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id));

create policy "item_matches: insert own"
  on public.item_matches for insert
  to authenticated
  with check (exists (select 1 from public.list_items i where i.id = item_id));

create policy "item_matches: update own"
  on public.item_matches for update
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id))
  with check (exists (select 1 from public.list_items i where i.id = item_id));

create policy "item_matches: delete own"
  on public.item_matches for delete
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id));

revoke all on public.item_matches from anon, authenticated;
grant select, delete on public.item_matches to authenticated;
grant insert (item_id, store, product_id, chosen_by) on public.item_matches to authenticated;
grant update (product_id, chosen_by) on public.item_matches to authenticated;

-- ---------------------------------------------------------------------------
-- aliases: remembered "typed name + measure + store -> product"
-- ---------------------------------------------------------------------------
create table public.aliases (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  normalized_name text not null
                  check (normalized_name <> '' and normalized_name = lower(btrim(normalized_name))),
  measure_id      uuid references public.measures (id) on delete cascade,
  store           text not null check (store in ('dino', 'carrefour')),
  product_id      uuid not null references public.products (id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique nulls not distinct (owner_id, normalized_name, measure_id, store)
);

create index aliases_measure_id_idx on public.aliases (measure_id);
create index aliases_product_id_idx on public.aliases (product_id);

alter table public.aliases enable row level security;

create policy "aliases: read own"
  on public.aliases for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "aliases: insert own"
  on public.aliases for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and (measure_id is null or exists (select 1 from public.measures m where m.id = measure_id))
  );

create policy "aliases: update own"
  on public.aliases for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and (measure_id is null or exists (select 1 from public.measures m where m.id = measure_id))
  );

create policy "aliases: delete own"
  on public.aliases for delete
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.aliases from anon, authenticated;
grant select, delete on public.aliases to authenticated;
grant insert (owner_id, normalized_name, measure_id, store, product_id) on public.aliases to authenticated;
grant update (product_id) on public.aliases to authenticated;

create trigger aliases_set_updated_at
  before update on public.aliases
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- people, allocations: the per-person split
-- ---------------------------------------------------------------------------
create table public.people (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index people_owner_name_key on public.people (owner_id, lower(name));

create table public.allocations (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.list_items (id) on delete cascade,
  person_id  uuid not null references public.people (id) on delete cascade,
  quantity   numeric(10, 3) not null check (quantity >= 0),
  unique (item_id, person_id)
);

create index allocations_person_id_idx on public.allocations (person_id);

alter table public.people enable row level security;
alter table public.allocations enable row level security;

create policy "people: read own"
  on public.people for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "people: insert own"
  on public.people for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy "people: update own"
  on public.people for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "people: delete own"
  on public.people for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- Both ends of an allocation must be the user's own: the item (through its list)
-- and the person.
create policy "allocations: read own"
  on public.allocations for select
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id));

create policy "allocations: insert own"
  on public.allocations for insert
  to authenticated
  with check (
    exists (select 1 from public.list_items i where i.id = item_id)
    and exists (select 1 from public.people p where p.id = person_id)
  );

create policy "allocations: update own"
  on public.allocations for update
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id))
  with check (
    exists (select 1 from public.list_items i where i.id = item_id)
    and exists (select 1 from public.people p where p.id = person_id)
  );

create policy "allocations: delete own"
  on public.allocations for delete
  to authenticated
  using (exists (select 1 from public.list_items i where i.id = item_id));

revoke all on public.people, public.allocations from anon, authenticated;
grant select, delete on public.people, public.allocations to authenticated;
grant insert (id, owner_id, name) on public.people to authenticated;
grant update (name) on public.people to authenticated;
grant insert (item_id, person_id, quantity) on public.allocations to authenticated;
grant update (quantity) on public.allocations to authenticated;

create trigger people_set_updated_at
  before update on public.people
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- product_events: append-only activity log feeding the top five
-- ---------------------------------------------------------------------------
create table public.product_events (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  kind        text not null check (kind in ('added', 'selected', 'purchased')),
  occurred_at timestamptz not null default now()
);

create index product_events_owner_product_idx
  on public.product_events (owner_id, product_id, occurred_at desc);
create index product_events_product_id_idx on public.product_events (product_id);

alter table public.product_events enable row level security;

create policy "product_events: read own"
  on public.product_events for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "product_events: insert own"
  on public.product_events for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

-- No update or delete policy: events are history.
revoke all on public.product_events from anon, authenticated;
grant select on public.product_events to authenticated;
grant insert (owner_id, product_id, kind, occurred_at) on public.product_events to authenticated;

-- ---------------------------------------------------------------------------
-- purchases, purchase_lines: history that later list edits never touch
-- ---------------------------------------------------------------------------
create table public.purchases (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_list_id uuid references public.lists (id) on delete set null,
  store          text check (store is null or store in ('dino', 'carrefour')),
  purchased_at   date not null default current_date,
  created_at     timestamptz not null default now()
);

comment on table public.purchases is
  'Frozen copy of a list at purchase time. Statistics and suggestions read this, never lists.';

create index purchases_owner_date_idx on public.purchases (owner_id, purchased_at desc);
create index purchases_source_list_id_idx on public.purchases (source_list_id);

create table public.purchase_lines (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id) on delete cascade,
  product_id  uuid references public.products (id) on delete set null,
  name        text not null check (char_length(btrim(name)) between 1 and 200),
  category    text,
  quantity    numeric(10, 3) not null check (quantity > 0),
  unit_price  numeric(12, 2) not null check (unit_price >= 0), -- price paid per purchase unit
  created_at  timestamptz not null default now()
);

create index purchase_lines_purchase_id_idx on public.purchase_lines (purchase_id);
create index purchase_lines_product_id_idx on public.purchase_lines (product_id);

alter table public.purchases enable row level security;
alter table public.purchase_lines enable row level security;

-- A purchase may only point at one of the user's own lists.
create policy "purchases: read own"
  on public.purchases for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "purchases: insert own"
  on public.purchases for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and (source_list_id is null or exists (select 1 from public.lists l where l.id = source_list_id))
  );

create policy "purchases: update own"
  on public.purchases for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "purchases: delete own"
  on public.purchases for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- Lines are insert-and-delete only: a recorded price is never edited in place.
create policy "purchase_lines: read own"
  on public.purchase_lines for select
  to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));

create policy "purchase_lines: insert own"
  on public.purchase_lines for insert
  to authenticated
  with check (exists (select 1 from public.purchases p where p.id = purchase_id));

create policy "purchase_lines: delete own"
  on public.purchase_lines for delete
  to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));

revoke all on public.purchases, public.purchase_lines from anon, authenticated;
grant select, delete on public.purchases, public.purchase_lines to authenticated;
grant insert (id, owner_id, source_list_id, store, purchased_at) on public.purchases to authenticated;
grant update (store, purchased_at) on public.purchases to authenticated;
grant insert (purchase_id, product_id, name, category, quantity, unit_price)
  on public.purchase_lines to authenticated;

-- ---------------------------------------------------------------------------
-- favorites: pin/hide overrides; the automatic ones are derived from matches
-- ---------------------------------------------------------------------------
create table public.favorites (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  pinned     boolean not null default false,
  hidden     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, product_id),
  constraint favorites_not_pinned_and_hidden check (not (pinned and hidden))
);

create index favorites_product_id_idx on public.favorites (product_id);

alter table public.favorites enable row level security;

create policy "favorites: read own"
  on public.favorites for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy "favorites: insert own"
  on public.favorites for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy "favorites: update own"
  on public.favorites for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "favorites: delete own"
  on public.favorites for delete
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.favorites from anon, authenticated;
grant select, delete on public.favorites to authenticated;
grant insert (owner_id, product_id, pinned, hidden) on public.favorites to authenticated;
grant update (pinned, hidden) on public.favorites to authenticated;

create trigger favorites_set_updated_at
  before update on public.favorites
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- season_rules (owner_id null = default for everyone, read-only for clients)
-- Defaults are not seeded here: they need dedun's own category list (DEV-13).
-- ---------------------------------------------------------------------------
create table public.season_rules (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references auth.users (id) on delete cascade,
  category   text not null check (char_length(btrim(category)) >= 1),
  month      smallint not null check (month between 1 and 12),
  factor     numeric(5, 2) not null check (factor > 0 and factor <= 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (owner_id, category, month)
);

alter table public.season_rules enable row level security;

create policy "season_rules: read default and own"
  on public.season_rules for select
  to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));

create policy "season_rules: insert own"
  on public.season_rules for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy "season_rules: update own"
  on public.season_rules for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "season_rules: delete own"
  on public.season_rules for delete
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.season_rules from anon, authenticated;
grant select, delete on public.season_rules to authenticated;
grant insert (owner_id, category, month, factor) on public.season_rules to authenticated;
grant update (factor) on public.season_rules to authenticated;

create trigger season_rules_set_updated_at
  before update on public.season_rules
  for each row execute function public.set_updated_at();
