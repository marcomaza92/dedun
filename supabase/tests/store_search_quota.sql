-- Check for DEV-07 (DED-30). Run after 20261206130000_store_search_quota.sql is
-- applied, e.g. in the Supabase SQL editor or via `execute_sql`. Everything rolls
-- back; it raises on the first failed expectation and ends with a NOTICE on success.
begin;

insert into auth.users (id, instance_id, aud, role, email)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'c@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'd@example.test');

do $$
declare
  r record;
begin
  -- Spends up to the limit, then refuses.
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000c1', 3, 5, 3600);
  assert r.allowed and r.remaining = 2, 'first take: allowed, 2 left';
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000c1', 2, 5, 3600);
  assert r.allowed and r.remaining = 0, 'second take: allowed, 0 left';
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000c1', 1, 5, 3600);
  assert not r.allowed and r.remaining = 0, 'third take: refused';

  -- A refusal spends nothing.
  assert (select used from public.store_search_usage
           where user_id = '00000000-0000-0000-0000-0000000000c1') = 5,
         'a refusal must not change the counter';

  -- A request bigger than the remainder is refused whole, not partly served.
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000d2', 4, 5, 3600);
  assert r.allowed and r.remaining = 1, 'other user has their own budget';
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000d2', 2, 5, 3600);
  assert not r.allowed and r.remaining = 1, 'cost above the remainder is refused, remainder kept';

  -- A request bigger than the whole limit can never pass.
  select * into r from public.take_store_searches('00000000-0000-0000-0000-0000000000d2', 6, 5, 3600);
  assert not r.allowed, 'cost above the limit is refused';

  -- The window ends on the clock.
  assert r.reset_at > now() and r.reset_at <= now() + interval '3600 seconds',
         'reset_at is within one window';

  -- Bad arguments raise instead of silently allowing.
  begin
    perform * from public.take_store_searches('00000000-0000-0000-0000-0000000000c1', 0, 5, 3600);
    assert false, 'cost 0 should raise';
  exception when raise_exception then
    null;
  end;
end $$;

-- Only the service role can call it, and nobody else can read the table.
do $$
begin
  assert has_function_privilege('service_role', 'public.take_store_searches(uuid,integer,integer,integer)', 'execute'),
         'service_role can execute';
  assert not has_function_privilege('authenticated', 'public.take_store_searches(uuid,integer,integer,integer)', 'execute'),
         'authenticated cannot execute';
  assert not has_function_privilege('anon', 'public.take_store_searches(uuid,integer,integer,integer)', 'execute'),
         'anon cannot execute';
  assert not has_table_privilege('authenticated', 'public.store_search_usage', 'select'),
         'authenticated cannot read the table';
  assert (select relrowsecurity from pg_class where oid = 'public.store_search_usage'::regclass),
         'row-level security is on';
end $$;

do $$ begin raise notice 'store_search_quota checks passed'; end $$;

rollback;
