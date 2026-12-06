-- DEV-07 (DED-30): per-user limit on store searches. PTS sections 4, 11 and 16.
-- Fixed windows counted per user. Only the server calls it, with the service
-- role, so a user can neither read nor reset their own counter.

create table public.store_search_usage (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  used         integer     not null default 0 check (used >= 0),
  primary key (user_id, window_start)
);

comment on table public.store_search_usage is
  'Store searches spent per user and window; written by take_store_searches only.';

-- Row-level security on, with no policy and no grant: not even a signed-in
-- user can touch the table. The function below is the only way in.
alter table public.store_search_usage enable row level security;
revoke all on public.store_search_usage from anon, authenticated;

-- Spends `p_cost` from the user's budget for the current window, or refuses
-- without spending. A refusal leaves the counter as it was.
create function public.take_store_searches(
  p_user_id        uuid,
  p_cost           integer,
  p_limit          integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_used  integer;
begin
  if p_cost < 1 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'take_store_searches: cost, limit and window must be positive';
  end if;

  -- Windows line up with the clock, like the in-memory limiter in lib/stores.
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  -- Old windows are dead weight; drop this user's as we go.
  delete from public.store_search_usage
   where user_id = p_user_id and window_start < v_start;

  insert into public.store_search_usage (user_id, window_start)
  values (p_user_id, v_start)
  on conflict do nothing;

  -- The row lock makes concurrent calls take turns, so the limit cannot be passed.
  update public.store_search_usage u
     set used = u.used + p_cost
   where u.user_id = p_user_id
     and u.window_start = v_start
     and u.used + p_cost <= p_limit
  returning u.used into v_used;

  if found then
    return query
      select true, p_limit - v_used, v_start + make_interval(secs => p_window_seconds);
  else
    select u.used into v_used
      from public.store_search_usage u
     where u.user_id = p_user_id and u.window_start = v_start;
    return query
      select false, greatest(p_limit - v_used, 0), v_start + make_interval(secs => p_window_seconds);
  end if;
end;
$$;

revoke all on function public.take_store_searches(uuid, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.take_store_searches(uuid, integer, integer, integer)
  to service_role;
