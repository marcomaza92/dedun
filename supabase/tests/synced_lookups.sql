-- Check for DEV-17 (DED-58). Run after 20261210140000_synced_lookups.sql is
-- applied, e.g. in the Supabase SQL editor or via `execute_sql`. Everything rolls
-- back; it raises on the first failed expectation and ends with a NOTICE on success.
--
-- It looks only at its own rows, so it also passes on a database with real data.
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'sync@example.test', '{"full_name":"Sync"}');

insert into public.lists (id, owner_id, name)
values ('00000000-0000-0000-0000-00000000d101', '00000000-0000-0000-0000-0000000000d1', 'Mes');

-- The same name typed two ways is one lookup.
insert into public.list_items (id, list_id, name)
values
  ('00000000-0000-0000-0000-00000000d201', '00000000-0000-0000-0000-00000000d101', '  Zzsync   Yerba '),
  ('00000000-0000-0000-0000-00000000d202', '00000000-0000-0000-0000-00000000d101', 'zzsync yerba');

insert into public.products (id, barcode, name)
values
  ('00000000-0000-0000-0000-00000000d301', '99900000000001', 'Elegido'),
  ('00000000-0000-0000-0000-00000000d302', '99900000000002', 'Solo en el catalogo');

insert into public.item_matches (item_id, store, product_id, chosen_by)
values ('00000000-0000-0000-0000-00000000d201', 'carrefour',
        '00000000-0000-0000-0000-00000000d301', 'user');

do $$
declare
  mine text[];
begin
  select array_agg(kind || ':' || term order by kind, term) into mine
    from public.dino_sync_queue(now() - interval '1 hour', 1000000)
   where term like 'zzsync%' or term like '999000000000%';
  assert mine = array['barcode:99900000000001', 'name:zzsync yerba'],
         format('queue: names once, only chosen barcodes; got %s', mine);

  -- Looked up since the cut-off: not asked again, even when nothing was found.
  insert into public.synced_lookups (store, kind, term, products, fetched_at)
  values ('dino', 'name', 'zzsync yerba', '[]', now()),
         ('dino', 'barcode', '99900000000001', '[]', now() - interval '2 days');

  select array_agg(kind || ':' || term) into mine
    from public.dino_sync_queue(now() - interval '1 hour', 1000000)
   where term like 'zzsync%' or term like '999000000000%';
  assert mine = array['barcode:99900000000001'], format('only the old lookup is due; got %s', mine);

  assert (select count(*) from public.dino_sync_queue(now(), 0)) = 0, 'limit 0 returns nothing';
end $$;

-- A signed-in user can neither read the table nor call the queue.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);

do $$
begin
  begin
    perform 1 from public.synced_lookups;
    assert false, 'a user must not read synced lookups';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.dino_sync_queue(now(), 10);
    assert false, 'a user must not call the queue';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- The server can do both.
set local role service_role;

do $$
begin
  perform 1 from public.dino_sync_queue(now(), 10);
  insert into public.synced_lookups (store, kind, term, products, fetched_at)
  values ('dino', 'name', 'zzsync arroz', '[]', now())
  on conflict (store, kind, term) do update set fetched_at = excluded.fetched_at;
  raise notice 'synced_lookups: all checks passed';
end $$;

rollback;
