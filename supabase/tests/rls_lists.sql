-- RLS check for I-06 (DED-14). Run after 20261206130000_lists_purchases.sql is
-- applied, e.g. in the Supabase SQL editor or via `execute_sql`. Everything rolls
-- back; it raises an exception on the first failed expectation and ends with a
-- NOTICE on success.
--
-- Cast: user A owns data, user B is the intruder. Neither may read or change the
-- other's lists, items, matches, aliases, people, allocations, events,
-- purchases, favorites, custom measures or season rules.
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'a@example.test', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'b@example.test', '{"full_name":"Beto"}');

-- Shared catalog rows are written by the server (superuser here).
insert into public.products (id, barcode, name, brand, category, content_amount, content_unit)
values ('00000000-0000-0000-0000-00000000c001', '7790000000001', 'Huevos blancos x30',
        'Granja', 'Huevos', 30, 'unit');
insert into public.store_products (product_id, store, store_product_id)
values ('00000000-0000-0000-0000-00000000c001', 'dino', 'dino-1');

do $$
begin
  assert (select count(*) from public.measures where owner_id is null) >= 6,
         'built-in measures are seeded';
  assert (select amount from public.measures where owner_id is null and name = 'Maple') = 30,
         'maple is 30 units';
end $$;

-- ===========================================================================
-- User A builds a full data set.
-- ===========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000000a1';
  prod constant uuid := '00000000-0000-0000-0000-00000000c001';
  maple uuid;
  my_measure uuid;
  v int;
  n int;
begin
  select id into maple from public.measures where owner_id is null and name = 'Maple';

  -- owner_id defaults to the caller.
  insert into public.lists (id, name) values ('00000000-0000-0000-0000-00000000a101', 'Mes');
  assert (select owner_id from public.lists) = a, 'owner_id defaults to auth.uid()';

  insert into public.measures (owner_id, name, kind, amount, base_unit)
    values (a, 'Bolsón', 'fixed', 5, 'unit') returning id into my_measure;

  insert into public.list_items (id, list_id, name, category, quantity, measure_id, unit_price)
    values ('00000000-0000-0000-0000-00000000a201',
            '00000000-0000-0000-0000-00000000a101', 'huevos', 'Huevos', 2, maple, 5000),
           ('00000000-0000-0000-0000-00000000a202',
            '00000000-0000-0000-0000-00000000a101', 'bolsas', 'Hogar', 1, my_measure, null);

  insert into public.item_matches (item_id, store, product_id, chosen_by)
    values ('00000000-0000-0000-0000-00000000a201', 'dino', prod, 'user');
  insert into public.aliases (owner_id, normalized_name, measure_id, store, product_id)
    values (a, 'huevos', maple, 'dino', prod);
  insert into public.people (id, name) values ('00000000-0000-0000-0000-00000000a301', 'Ana');
  insert into public.allocations (item_id, person_id, quantity)
    values ('00000000-0000-0000-0000-00000000a201',
            '00000000-0000-0000-0000-00000000a301', 2);
  insert into public.product_events (owner_id, product_id, kind) values (a, prod, 'added');
  insert into public.favorites (owner_id, product_id, pinned) values (a, prod, true);
  insert into public.season_rules (owner_id, category, month, factor)
    values (a, 'Harinas', 1, 0.8);

  insert into public.purchases (id, source_list_id, store, purchased_at)
    values ('00000000-0000-0000-0000-00000000a401',
            '00000000-0000-0000-0000-00000000a101', 'dino', '2026-12-01');
  insert into public.purchase_lines (purchase_id, product_id, name, category, quantity, unit_price)
    values ('00000000-0000-0000-0000-00000000a401', prod, 'huevos', 'Huevos', 2, 5000);

  -- Optimistic concurrency: version starts at 1 and every update bumps it.
  assert (select version from public.lists) = 1, 'new list starts at version 1';
  update public.lists set name = 'Mes 2' where version = 1;
  get diagnostics n = row_count;
  assert n = 1, 'update with current version succeeds';
  assert (select version from public.lists) = 2, 'update bumps version';
  update public.lists set name = 'Stale write' where version = 1;
  get diagnostics n = row_count;
  assert n = 0, 'update with a stale version changes nothing';
  assert (select name from public.lists) = 'Mes 2', 'stale write did not overwrite';

  update public.list_items set quantity = 3
    where id = '00000000-0000-0000-0000-00000000a201' and version = 1;
  get diagnostics n = row_count;
  assert n = 1, 'item update with current version succeeds';
  assert (select version from public.list_items
          where id = '00000000-0000-0000-0000-00000000a201') = 2, 'item version bumped';

  -- The client cannot write the version or reassign ownership.
  begin
    update public.lists set version = 99;
    raise exception 'A wrote lists.version';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.lists set owner_id = '00000000-0000-0000-0000-0000000000b2';
    raise exception 'A gave a list away';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.list_items set list_id = '00000000-0000-0000-0000-00000000a101';
    raise exception 'A moved an item';
  exception when insufficient_privilege then null;
  end;

  -- Data-shape checks.
  begin
    insert into public.list_items (list_id, name, quantity)
      values ('00000000-0000-0000-0000-00000000a101', 'x', 0);
    raise exception 'zero quantity accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.list_items (list_id, name, match_status)
      values ('00000000-0000-0000-0000-00000000a101', 'x', 'bogus');
    raise exception 'bad match status accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.measures (owner_id, name, kind, amount, base_unit)
      values (a, 'Roto', 'container', 3, 'g');
    raise exception 'container with an amount accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.favorites (owner_id, product_id, pinned, hidden)
      values (a, '00000000-0000-0000-0000-00000000c001', true, true);
    raise exception 'pinned and hidden accepted';
  exception when check_violation or unique_violation then null;
  end;

  -- Events are history: no update, no delete.
  begin
    update public.product_events set kind = 'purchased';
    raise exception 'A edited an event';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.product_events;
    raise exception 'A deleted an event';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Sanity: A sees their own data, the catalog and the built-ins.
do $$
begin
  assert (select count(*) from public.lists) = 1, 'A sees their list';
  assert (select count(*) from public.list_items) = 2, 'A sees their items';
  assert (select count(*) from public.products) = 1, 'A reads the catalog';
  assert (select count(*) from public.measures where owner_id is null) >= 6, 'A sees built-ins';
  assert (select count(*) from public.measures where owner_id is not null) = 1, 'A sees own measure';
end $$;

-- ===========================================================================
-- User B: sees nothing of A's, and every write against A's rows fails.
-- ===========================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);

do $$
declare
  b constant uuid := '00000000-0000-0000-0000-0000000000b2';
  a constant uuid := '00000000-0000-0000-0000-0000000000a1';
  a_list constant uuid := '00000000-0000-0000-0000-00000000a101';
  a_item constant uuid := '00000000-0000-0000-0000-00000000a201';
  a_person constant uuid := '00000000-0000-0000-0000-00000000a301';
  prod constant uuid := '00000000-0000-0000-0000-00000000c001';
  b_list uuid;
  b_item uuid;
  n int;
begin
  -- Reads.
  assert (select count(*) from public.lists) = 0, 'B cannot read A''s lists';
  assert (select count(*) from public.list_items) = 0, 'B cannot read A''s items';
  assert (select count(*) from public.item_matches) = 0, 'B cannot read A''s matches';
  assert (select count(*) from public.aliases) = 0, 'B cannot read A''s aliases';
  assert (select count(*) from public.people) = 0, 'B cannot read A''s people';
  assert (select count(*) from public.allocations) = 0, 'B cannot read A''s allocations';
  assert (select count(*) from public.product_events) = 0, 'B cannot read A''s events';
  assert (select count(*) from public.purchases) = 0, 'B cannot read A''s purchases';
  assert (select count(*) from public.purchase_lines) = 0, 'B cannot read A''s purchase lines';
  assert (select count(*) from public.favorites) = 0, 'B cannot read A''s favorites';
  assert (select count(*) from public.season_rules) = 0, 'B cannot read A''s season rules';
  assert (select count(*) from public.measures where owner_id is not null) = 0,
         'B cannot read A''s custom measures';
  assert (select count(*) from public.measures where owner_id is null) >= 6,
         'B still sees the built-in measures';
  assert (select count(*) from public.products) = 1, 'B reads the shared catalog';
  assert (select count(*) from public.store_products) = 1, 'B reads store products';

  -- Updates and deletes silently match zero rows.
  update public.lists set name = 'Hacked' where id = a_list;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s list';
  update public.list_items set name = 'Hacked' where id = a_item;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s item';
  update public.people set name = 'Hacked' where id = a_person;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s person';
  update public.purchases set store = 'carrefour';
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s purchase';
  update public.favorites set hidden = true;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s favorites';
  update public.aliases set product_id = prod;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s aliases';
  update public.season_rules set factor = 5;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s season rules';
  update public.measures set name = 'Hacked' where owner_id = a;
  get diagnostics n = row_count; assert n = 0, 'B cannot update A''s measure';

  delete from public.lists where id = a_list;
  get diagnostics n = row_count; assert n = 0, 'B cannot delete A''s list';
  delete from public.list_items;
  get diagnostics n = row_count; assert n = 0, 'B cannot delete A''s items';
  delete from public.purchases;
  get diagnostics n = row_count; assert n = 0, 'B cannot delete A''s purchases';
  delete from public.purchase_lines;
  get diagnostics n = row_count; assert n = 0, 'B cannot delete A''s purchase lines';

  -- Inserts into or under A's rows are rejected.
  begin
    insert into public.lists (owner_id, name) values (a, 'Planted');
    raise exception 'B created a list for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.list_items (list_id, name) values (a_list, 'Planted');
    raise exception 'B added an item to A''s list';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.item_matches (item_id, store, product_id, chosen_by)
      values (a_item, 'carrefour', prod, 'user');
    raise exception 'B matched A''s item';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.purchases (source_list_id, store) values (a_list, 'dino');
    raise exception 'B bought from A''s list';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.purchase_lines (purchase_id, name, quantity, unit_price)
      values ('00000000-0000-0000-0000-00000000a401', 'Planted', 1, 1);
    raise exception 'B added a line to A''s purchase';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.product_events (owner_id, product_id, kind) values (a, prod, 'added');
    raise exception 'B wrote an event for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.favorites (owner_id, product_id) values (a, prod);
    raise exception 'B wrote a favorite for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.season_rules (owner_id, category, month, factor) values (a, 'X', 1, 1);
    raise exception 'B wrote a season rule for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.season_rules (owner_id, category, month, factor) values (null, 'X', 1, 1);
    raise exception 'B wrote a default season rule';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.measures (owner_id, name, kind) values (null, 'Global', 'container');
    raise exception 'B wrote a built-in measure';
  exception when insufficient_privilege then null;
  end;

  -- B's own data works, and cannot be cross-wired to A's.
  insert into public.lists (name) values ('Lista de Beto') returning id into b_list;
  insert into public.list_items (list_id, name) values (b_list, 'pan') returning id into b_item;
  insert into public.people (name) values ('Beto');

  begin
    insert into public.allocations (item_id, person_id, quantity)
      values (b_item, a_person, 1);
    raise exception 'B allocated to A''s person';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.allocations (item_id, person_id, quantity)
      select b_item, p.id, 1 from public.people p where p.owner_id = b
      union all select a_item, p.id, 1 from public.people p where p.owner_id = b;
    raise exception 'B allocated onto A''s item';
  exception when insufficient_privilege then null;
  end;

  -- B writes to catalog tables fail.
  begin
    insert into public.products (name) values ('Planted');
    raise exception 'B wrote the catalog';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.products set name = 'Hacked';
    raise exception 'B updated the catalog';
  exception when insufficient_privilege then null;
  end;
end $$;

-- B cannot point their own item or alias at A's custom measure.
reset role;
do $$ begin
  create temp table _a_measure on commit drop as
    select id from public.measures where owner_id = '00000000-0000-0000-0000-0000000000a1';
  grant select on _a_measure to authenticated;
end $$;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);

do $$
declare
  a_measure uuid := (select id from _a_measure);
  b_list uuid := (select id from public.lists);
begin
  begin
    insert into public.list_items (list_id, name, measure_id) values (b_list, 'x', a_measure);
    raise exception 'B used A''s measure on an item';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.aliases (owner_id, normalized_name, measure_id, store, product_id)
      values ('00000000-0000-0000-0000-0000000000b2', 'x', a_measure, 'dino',
              '00000000-0000-0000-0000-00000000c001');
    raise exception 'B used A''s measure on an alias';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A still has everything, unchanged.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.lists) = 1, 'A still has one list';
  assert (select name from public.lists) = 'Mes 2', 'A''s list was not renamed by B';
  assert (select count(*) from public.list_items) = 2, 'A''s items untouched by B';
  assert (select count(*) from public.people) = 1, 'A sees only their own person';
  assert (select count(*) from public.purchases) = 1, 'A''s purchase kept';
  assert (select count(*) from public.purchase_lines) = 1, 'A''s purchase line kept';
end $$;

-- A purchase keeps its prices and date after the list is edited or deleted.
do $$
begin
  update public.list_items set unit_price = 9999, quantity = 7
    where id = '00000000-0000-0000-0000-00000000a201';
  assert (select unit_price from public.purchase_lines) = 5000, 'purchase price frozen';
  assert (select quantity from public.purchase_lines) = 2, 'purchase quantity frozen';
  delete from public.lists;
  assert (select count(*) from public.purchases) = 1, 'purchase survives list deletion';
  assert (select source_list_id from public.purchases) is null,
         'source list reference is cleared';
  assert (select purchased_at from public.purchases) = date '2026-12-01', 'purchase date kept';
  assert (select count(*) from public.list_items) = 0, 'items go with their list';
  assert (select count(*) from public.allocations) = 0, 'allocations go with their items';
end $$;

-- ===========================================================================
-- Anonymous gets nothing.
-- ===========================================================================
reset role;
set local role anon;
do $$
declare t text;
begin
  foreach t in array array[
    'products', 'store_products', 'measures', 'lists', 'list_items', 'item_matches',
    'aliases', 'people', 'allocations', 'product_events', 'purchases',
    'purchase_lines', 'favorites', 'season_rules'
  ] loop
    begin
      execute format('select 1 from public.%I', t);
      raise exception 'anon read %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;

-- Every public table must have row-level security enabled.
do $$
declare t text;
begin
  select c.relname into t
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  limit 1;
  assert t is null, format('table public.%s has row-level security disabled', t);
end $$;

do $$ begin raise notice 'rls_lists: all checks passed'; end $$;
rollback;
