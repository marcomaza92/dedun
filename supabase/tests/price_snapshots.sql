-- Check for I-07 (DED-31). Run after 20261206132000_price_snapshots.sql is applied,
-- e.g. in the Supabase SQL editor or via `execute_sql`. Everything rolls back; it
-- raises on the first failed expectation and ends with a NOTICE on success.
begin;

insert into public.products (id, barcode, name)
values
  ('00000000-0000-0000-0000-0000000000a1', '7790000000001', 'Con codigo'),
  ('00000000-0000-0000-0000-0000000000a2', null, 'Sin codigo');

insert into public.store_products (id, product_id, store, store_product_id)
values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'carrefour', 'sku-1'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'carrefour', 'sku-2'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a1', 'dino', 'sku-3');

do $$
declare
  due_ids uuid[];
begin
  -- Queue: only the store asked for, only products with a barcode.
  select array_agg(id) into due_ids from public.store_products_due_for_snapshot('carrefour', interval '7 days', 10);
  assert due_ids = array['00000000-0000-0000-0000-0000000000b1']::uuid[], 'carrefour queue: barcode products only';

  -- Never-checked first, then the oldest.
  update public.store_products set snapshot_checked_at = now() - interval '30 days'
   where id = '00000000-0000-0000-0000-0000000000b3';
  assert (select count(*) from public.store_products_due_for_snapshot('dino', interval '7 days', 10)) = 1,
         'a product checked 30 days ago is due';

  -- Recently checked drops out of the queue.
  update public.store_products set snapshot_checked_at = now() - interval '1 day'
   where id = '00000000-0000-0000-0000-0000000000b3';
  assert (select count(*) from public.store_products_due_for_snapshot('dino', interval '7 days', 10)) = 0,
         'a product checked yesterday is not due';

  -- The limit is honoured.
  assert (select count(*) from public.store_products_due_for_snapshot('carrefour', interval '7 days', 0)) = 0,
         'limit 0 returns nothing';

  -- One snapshot per product, region and UTC day.
  insert into public.price_snapshots (store_product_id, price, region_postal_code, fetched_at)
  values ('00000000-0000-0000-0000-0000000000b1', 100, '5000', '2026-12-07 06:00:00+00');
  insert into public.price_snapshots (store_product_id, price, region_postal_code, fetched_at)
  values ('00000000-0000-0000-0000-0000000000b1', 110, '5000', '2026-12-14 06:00:00+00');
  begin
    insert into public.price_snapshots (store_product_id, price, region_postal_code, fetched_at)
    values ('00000000-0000-0000-0000-0000000000b1', 120, '5000', '2026-12-14 23:00:00+00');
    assert false, 'a second snapshot on the same day should be refused';
  exception when unique_violation then
    null;
  end;

  -- Prices must be positive.
  begin
    insert into public.price_snapshots (store_product_id, price, region_postal_code)
    values ('00000000-0000-0000-0000-0000000000b1', 0, '5000');
    assert false, 'a zero price should be refused';
  exception when check_violation then
    null;
  end;

  -- Snapshots go away with their store product.
  delete from public.store_products where id = '00000000-0000-0000-0000-0000000000b1';
  assert (select count(*) from public.price_snapshots) = 0, 'snapshots cascade with the store product';
end $$;

-- Access: signed-in users read, nobody but the server writes.
do $$
begin
  assert (select relrowsecurity from pg_class where oid = 'public.price_snapshots'::regclass),
         'row-level security is on';
  assert has_table_privilege('authenticated', 'public.price_snapshots', 'select'), 'authenticated reads';
  assert not has_table_privilege('authenticated', 'public.price_snapshots', 'insert'), 'authenticated cannot insert';
  assert not has_table_privilege('authenticated', 'public.price_snapshots', 'update'), 'authenticated cannot update';
  assert not has_table_privilege('authenticated', 'public.price_snapshots', 'delete'), 'authenticated cannot delete';
  assert not has_table_privilege('anon', 'public.price_snapshots', 'select'), 'anon cannot read';
  assert not has_column_privilege('authenticated', 'public.store_products', 'snapshot_checked_at', 'update'),
         'authenticated cannot write the check date';
  assert has_function_privilege('service_role', 'public.store_products_due_for_snapshot(text,interval,integer)', 'execute'),
         'service_role runs the queue';
  assert not has_function_privilege('authenticated', 'public.store_products_due_for_snapshot(text,interval,integer)', 'execute'),
         'authenticated cannot run the queue';
  assert exists (select 1 from pg_policies where tablename = 'price_snapshots' and cmd = 'SELECT'),
         'a read policy exists';
  assert not exists (select 1 from pg_policies where tablename = 'price_snapshots' and cmd <> 'SELECT'),
         'no write policy exists';
end $$;

do $$ begin raise notice 'price_snapshots checks passed'; end $$;

rollback;
