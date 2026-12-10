-- Check for DEV-05 (DED-28). Run after 20261210120000_record_and_import_purchases.sql
-- is applied, e.g. in the Supabase SQL editor or via `execute_sql`. Everything
-- rolls back; it raises an exception on the first failed expectation and ends
-- with a NOTICE on success.
--
-- Cast: user A records purchases, user B is the intruder.
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'a@example.test', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'b@example.test', '{"full_name":"Beto"}');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000000a1';
  list constant uuid := '00000000-0000-0000-0000-00000000a101';
  bought uuid;
  n int;
begin
  insert into public.lists (id, name) values (list, 'Mes');
  insert into public.list_items (list_id, name, quantity, unit_price)
    values (list, 'leche', 2, 1500), (list, 'huevos', 1, null);

  bought := public.create_purchase(
    'Mes', '2026-12-01',
    '[{"name":"leche","quantity":2,"unit_price":1500},{"name":"huevos","quantity":1,"unit_price":null}]',
    'dino', list);

  assert (select owner_id from public.purchases where id = bought) = a, 'owned by the caller';
  assert (select count(*) from public.purchase_lines where purchase_id = bought) = 2,
         'both lines are saved';
  assert (select unit_price from public.purchase_lines where name = 'huevos') is null,
         'an unknown price stays null';

  -- Editing, renaming and deleting the list leave the purchase alone.
  update public.list_items set unit_price = 9999, quantity = 7 where list_id = list;
  update public.lists set name = 'Otro nombre' where id = list;
  assert (select name from public.purchases where id = bought) = 'Mes', 'name is kept';
  assert (select purchased_at from public.purchases where id = bought) = date '2026-12-01',
         'date is kept';
  assert (select sum(quantity * unit_price) from public.purchase_lines
          where purchase_id = bought) = 3000, 'prices are kept';
  delete from public.lists where id = list;
  assert (select count(*) from public.purchase_lines where purchase_id = bought) = 2,
         'lines survive the list';
  assert (select source_list_id from public.purchases where id = bought) is null,
         'the link to a deleted list is cleared';

  -- All or nothing: a bad line leaves no purchase behind.
  select count(*) into n from public.purchases;
  begin
    perform public.create_purchase('Mala', '2026-12-01',
      '[{"name":"leche","quantity":1},{"name":"pan","quantity":0}]');
    raise exception 'a zero quantity was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.create_purchase('Vacía', '2026-12-01', '[]');
    raise exception 'an empty purchase was accepted';
  exception when invalid_parameter_value then null;
  end;
  assert (select count(*) from public.purchases) = n, 'failed calls save nothing';

  -- The same archived session cannot be imported twice.
  perform public.create_purchase('Vieja', '2026-10-01', '[{"name":"pan","quantity":1}]',
                                 p_import_key => 'session-1');
  begin
    perform public.create_purchase('Vieja', '2026-10-01', '[{"name":"pan","quantity":1}]',
                                   p_import_key => 'session-1');
    raise exception 'a session was imported twice';
  exception when unique_violation then null;
  end;

  insert into public.lists (id, name) values (list, 'Mes');
end $$;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.purchases) = 0, 'B sees none of A''s purchases';
  begin
    perform public.create_purchase('Ajena', '2026-12-01', '[{"name":"pan","quantity":1}]',
      p_source_list_id => '00000000-0000-0000-0000-00000000a101');
    raise exception 'B recorded a purchase from A''s list';
  exception when insufficient_privilege then null;
  end;
  -- Keys are per user.
  perform public.create_purchase('Mía', '2026-10-01', '[{"name":"pan","quantity":1}]',
                                 p_import_key => 'session-1');
end $$;

set local role anon;

do $$
begin
  begin
    perform public.create_purchase('Anónima', '2026-12-01', '[{"name":"pan","quantity":1}]');
    raise exception 'anon may call create_purchase';
  exception when insufficient_privilege then null;
  end;
  raise notice 'purchases: all checks passed';
end $$;

rollback;
