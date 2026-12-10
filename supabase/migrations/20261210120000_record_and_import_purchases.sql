-- DEV-05 (DED-28): record purchases and import the old calculator's archive.
-- Depends on 20261206130000_lists_purchases.sql.

-- A purchase keeps its own name, so renaming or deleting the list it came from
-- does not rewrite history. `import_key` remembers which archived session a
-- purchase came from, so importing the same file twice adds nothing.
alter table public.purchases
  add column name text
    check (name is null or char_length(btrim(name)) between 1 and 100),
  add column import_key text
    check (import_key is null or char_length(import_key) between 1 and 200);

update public.purchases p
set name = l.name
from public.lists l
where l.id = p.source_list_id;

-- Null keys never collide: only imports are deduplicated.
create unique index purchases_owner_import_key_idx
  on public.purchases (owner_id, import_key);

grant insert (name, import_key) on public.purchases to authenticated;

-- A product bought without a known price is still part of the purchase.
-- Unknown is null, never zero, so statistics can leave it out.
alter table public.purchase_lines
  alter column unit_price drop not null;

-- Saves a purchase and its lines together or not at all. `security invoker`:
-- row-level security and the column grants apply exactly as for direct inserts.
create function public.create_purchase(
  p_name           text,
  p_purchased_at   date,
  p_lines          jsonb,
  p_store          text default null,
  p_source_list_id uuid default null,
  p_import_key     text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'a purchase needs at least one line' using errcode = '22023';
  end if;

  insert into public.purchases (name, purchased_at, store, source_list_id, import_key)
  values (p_name, p_purchased_at, p_store, p_source_list_id, p_import_key)
  returning id into new_id;

  insert into public.purchase_lines (purchase_id, product_id, name, category, quantity, unit_price)
  select new_id, line.product_id, line.name, line.category, line.quantity, line.unit_price
  from jsonb_to_recordset(p_lines) as line (
    product_id uuid,
    name       text,
    category   text,
    quantity   numeric,
    unit_price numeric
  );

  return new_id;
end;
$$;

revoke all on function public.create_purchase(text, date, jsonb, text, uuid, text)
  from public, anon;
grant execute on function public.create_purchase(text, date, jsonb, text, uuid, text)
  to authenticated;
