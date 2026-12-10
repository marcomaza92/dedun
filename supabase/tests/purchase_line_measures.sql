-- Check for BUG-05 (DED-56). Run after 20261210130000_purchase_line_measure.sql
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

-- A's own measures, with known ids: one to delete, one for B to try to use.
insert into public.measures (id, owner_id, name, kind, amount, base_unit)
values
  ('00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-0000000000a1',
   'Cajón', 'fixed', 180, 'unit'),
  ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-0000000000a1',
   'Bandeja', 'fixed', 20, 'unit');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
declare
  own constant uuid := '00000000-0000-0000-0000-00000000a201';
  maple uuid;
  bought uuid;
begin
  select id into maple from public.measures where owner_id is null and name = 'Maple';

  bought := public.create_purchase('Mes', '2026-12-01', jsonb_build_array(
    jsonb_build_object('name', 'huevos', 'quantity', 2, 'measure_id', maple),
    jsonb_build_object('name', 'huevos de campo', 'quantity', 1, 'measure_id', own),
    jsonb_build_object('name', 'leche', 'quantity', 3, 'measure_id', null),
    jsonb_build_object('name', 'pan', 'quantity', 1)));

  assert (select measure_id from public.purchase_lines where name = 'huevos') = maple,
         'a built-in measure is saved';
  assert (select measure_id from public.purchase_lines where name = 'huevos de campo') = own,
         'a custom measure is saved';
  assert (select count(*) from public.purchase_lines
          where purchase_id = bought and measure_id is null) = 2,
         'no measure stays null, whether sent or left out';

  -- Deleting a measure keeps the history.
  delete from public.measures where id = own;
  assert (select count(*) from public.purchase_lines where purchase_id = bought) = 4,
         'lines survive their measure';
  assert (select measure_id from public.purchase_lines where name = 'huevos de campo') is null,
         'the link to a deleted measure is cleared';
end $$;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);

do $$
declare
  theirs constant uuid := '00000000-0000-0000-0000-00000000a202';
  mine uuid;
begin
  begin
    perform public.create_purchase('Ajena', '2026-12-01', jsonb_build_array(
      jsonb_build_object('name', 'huevos', 'quantity', 1, 'measure_id', theirs)));
    raise exception 'B used A''s measure through create_purchase';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.purchases) = 0, 'the refused call saves nothing';

  mine := public.create_purchase('Mía', '2026-12-01', '[{"name":"pan","quantity":1}]');
  begin
    insert into public.purchase_lines (purchase_id, name, quantity, measure_id)
      values (mine, 'huevos', 1, theirs);
    raise exception 'B used A''s measure in a direct insert';
  exception when insufficient_privilege then null;
  end;
  raise notice 'purchase line measures: all checks passed';
end $$;

rollback;
