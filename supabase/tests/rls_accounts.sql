-- RLS check for I-05 (DED-13). Run after the migration is applied, e.g. in the
-- Supabase SQL editor or via `execute_sql`. Everything rolls back; it raises an
-- exception on the first failed expectation and ends with a NOTICE on success.
begin;

-- Two fake Google users; the trigger must create their profiles.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'a@example.test',
   '{"full_name":"Ana","picture":"https://example.test/a.png"}'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'b@example.test',
   '{"name":"Beto","avatar_url":"https://example.test/b.png"}');

do $$
begin
  assert (select count(*) from public.profiles
          where id in ('00000000-0000-0000-0000-0000000000a1',
                       '00000000-0000-0000-0000-0000000000b2')) = 2,
         'trigger should create one profile per user';
  assert (select name from public.profiles
          where id = '00000000-0000-0000-0000-0000000000a1') = 'Ana', 'full_name copied';
  assert (select name from public.profiles
          where id = '00000000-0000-0000-0000-0000000000b2') = 'Beto', 'name fallback copied';
  assert (select avatar_url from public.profiles
          where id = '00000000-0000-0000-0000-0000000000b2') = 'https://example.test/b.png',
         'avatar_url copied';
end $$;

-- Act as user A.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert (select count(*) from public.profiles) = 1, 'A sees only their own profile';
  assert (select count(*) from public.profiles
          where id = '00000000-0000-0000-0000-0000000000b2') = 0, 'A cannot read B';

  update public.profiles set name = 'Hacked'
    where id = '00000000-0000-0000-0000-0000000000b2';
  get diagnostics n = row_count;
  assert n = 0, 'A cannot update B';

  update public.profiles set theme = 'dark'
    where id = '00000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  assert n = 1, 'A can update their own theme';

  begin
    update public.profiles set id = '00000000-0000-0000-0000-0000000000b2'
      where id = '00000000-0000-0000-0000-0000000000a1';
    raise exception 'A changed the id column';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.profiles set avatar_path = '00000000-0000-0000-0000-0000000000b2/x.png';
    raise exception 'A pointed their avatar at B''s folder';
  exception when check_violation then null;
  end;

  begin
    insert into public.profiles (id) values (gen_random_uuid());
    raise exception 'A inserted a profile';
  exception when insufficient_privilege then null;
  end;

  -- Storage: own folder only.
  insert into storage.objects (bucket_id, name, owner)
    values ('avatars', '00000000-0000-0000-0000-0000000000a1/avatar.png',
            '00000000-0000-0000-0000-0000000000a1');
  begin
    insert into storage.objects (bucket_id, name, owner)
      values ('avatars', '00000000-0000-0000-0000-0000000000b2/avatar.png',
              '00000000-0000-0000-0000-0000000000a1');
    raise exception 'A uploaded into B''s folder';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Switch to user B: must not see A's avatar object.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);

do $$
begin
  assert (select count(*) from public.profiles) = 1, 'B sees only their own profile';
  assert (select count(*) from public.profiles
          where id = '00000000-0000-0000-0000-0000000000a1') = 0, 'B cannot read A';
  assert (select theme from public.profiles) = 'system', 'A''s update did not touch B';
  assert (select count(*) from storage.objects where bucket_id = 'avatars') = 0,
         'B cannot see A''s avatar';
end $$;

-- Anonymous sees nothing.
reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.profiles;
    raise exception 'anon read profiles';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$ begin raise notice 'rls_accounts: all checks passed'; end $$;
rollback;
