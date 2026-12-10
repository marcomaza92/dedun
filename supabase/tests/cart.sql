-- RLS check for DEV-19 (DED-61). Run after
-- 20261210150000_cart_and_scanned_barcodes.sql is applied, e.g. in the Supabase
-- SQL editor or via `execute_sql`. Everything rolls back; it raises on the first
-- failed expectation and ends with a NOTICE on success.
--
-- Cast: user A owns a list, user B is the intruder. It looks only at its own
-- rows, so it also passes on a database with real data.
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'cart-a@example.test', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'cart-b@example.test', '{"full_name":"Beto"}');

-- ===========================================================================
-- User A fills a cart.
-- ===========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  insert into public.lists (id, name)
    values ('00000000-0000-0000-0000-00000000e101', 'Mes'),
           ('00000000-0000-0000-0000-00000000e102', 'Otra');
  insert into public.list_items (id, list_id, name)
    values ('00000000-0000-0000-0000-00000000e201',
            '00000000-0000-0000-0000-00000000e101', 'leche'),
           ('00000000-0000-0000-0000-00000000e202',
            '00000000-0000-0000-0000-00000000e102', 'yerba');

  -- One line for a list item, one for something not on the list.
  insert into public.cart_lines (list_id, item_id, name, barcode, store, quantity, unit_price)
    values ('00000000-0000-0000-0000-00000000e101', '00000000-0000-0000-0000-00000000e201',
            'leche', '7790742034502', 'dino', 2, 2650),
           ('00000000-0000-0000-0000-00000000e101', null,
            'alfajores', null, 'dino', 1, 9800);

  update public.cart_lines set unit_price = 2700 where name = 'leche';
  get diagnostics n = row_count;
  assert n = 1, 'the owner can correct a shelf price';

  begin
    insert into public.cart_lines (list_id, item_id, name, store, quantity, unit_price)
      values ('00000000-0000-0000-0000-00000000e101', '00000000-0000-0000-0000-00000000e201',
              'leche otra vez', 'dino', 1, 1);
    assert false, 'an item has at most one line';
  exception when unique_violation then
    null;
  end;

  begin
    insert into public.cart_lines (list_id, item_id, name, store, quantity, unit_price)
      values ('00000000-0000-0000-0000-00000000e101', '00000000-0000-0000-0000-00000000e202',
              'yerba', 'dino', 1, 1);
    assert false, 'a line cannot point at an item of another list';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.cart_lines set list_id = '00000000-0000-0000-0000-00000000e102';
    assert false, 'a line cannot be moved to another list';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- ===========================================================================
-- User B can neither see nor touch it.
-- ===========================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  assert (select count(*) from public.cart_lines) = 0, 'B reads no lines of A';

  update public.cart_lines set unit_price = 1;
  get diagnostics n = row_count;
  assert n = 0, 'B updates no lines of A';

  delete from public.cart_lines;
  get diagnostics n = row_count;
  assert n = 0, 'B deletes no lines of A';

  begin
    insert into public.cart_lines (list_id, name, store, quantity, unit_price)
      values ('00000000-0000-0000-0000-00000000e101', 'intruso', 'dino', 1, 1);
    assert false, 'B cannot add to the cart of A';
  exception when insufficient_privilege then
    null;
  end;

  insert into public.lists (id, name) values ('00000000-0000-0000-0000-00000000e103', 'De B');
  begin
    insert into public.cart_lines (list_id, item_id, name, store, quantity, unit_price)
      values ('00000000-0000-0000-0000-00000000e103', '00000000-0000-0000-0000-00000000e201',
              'intruso', 'dino', 1, 1);
    assert false, 'B cannot point a line at an item of A';
  exception when insufficient_privilege then
    null;
  end;

  -- The queue of scanned barcodes is server only.
  begin
    perform 1 from public.scanned_barcodes;
    assert false, 'a user must not read scanned barcodes';
  exception when insufficient_privilege then
    null;
  end;
  begin
    insert into public.scanned_barcodes (barcode) values ('99900000000009');
    assert false, 'a user must not queue barcodes directly';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- Signed out: nothing at all.
set local role anon;

do $$
begin
  begin
    perform 1 from public.cart_lines;
    assert false, 'anon must not read carts';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- ===========================================================================
-- The owner records the purchase, which empties that cart only.
-- ===========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.cart_lines) = 2, 'the cart survived B';
  assert (select unit_price from public.cart_lines where name = 'leche') = 2700,
         'the corrected price is kept';

  insert into public.cart_lines (list_id, item_id, name, store, quantity, unit_price)
    values ('00000000-0000-0000-0000-00000000e102', '00000000-0000-0000-0000-00000000e202',
            'yerba', 'dino', 1, 6990);

  perform public.create_purchase(
    'Mes', current_date,
    '[{"name":"leche","quantity":2,"unit_price":2700}]'::jsonb,
    'dino', '00000000-0000-0000-0000-00000000e101');

  assert (select count(*) from public.cart_lines
           where list_id = '00000000-0000-0000-0000-00000000e101') = 0,
         'recording the purchase empties the cart';
  assert (select count(*) from public.cart_lines
           where list_id = '00000000-0000-0000-0000-00000000e102') = 1,
         'other carts are left alone';

  -- Removing a list item takes its line with it.
  delete from public.list_items where id = '00000000-0000-0000-0000-00000000e202';
  assert (select count(*) from public.cart_lines) = 0, 'lines go with their item';
end $$;

-- ===========================================================================
-- The server queues a scanned barcode until a sync answers it.
-- ===========================================================================
set local role service_role;

do $$
begin
  insert into public.scanned_barcodes (barcode, requested_at)
    values ('99900000000009', now() - interval '1 minute');
  assert exists (
    select 1 from public.dino_sync_queue(now() - interval '1 hour', 1000000)
     where kind = 'barcode' and term = '99900000000009'
  ), 'a scanned barcode is queued';

  insert into public.synced_lookups (store, kind, term, products, fetched_at)
    values ('dino', 'barcode', '99900000000009', '[]', now());
  -- A later day: the cut-off is after the answer, and still nobody asked again.
  assert not exists (
    select 1 from public.dino_sync_queue(now() + interval '1 day', 1000000)
     where term = '99900000000009'
  ), 'once answered it leaves the queue';

  update public.scanned_barcodes set requested_at = now() + interval '1 hour'
   where barcode = '99900000000009';
  assert exists (
    select 1 from public.dino_sync_queue(now() + interval '1 day', 1000000)
     where term = '99900000000009'
  ), 'scanning it again queues it again';

  raise notice 'cart: all checks passed';
end $$;

rollback;
