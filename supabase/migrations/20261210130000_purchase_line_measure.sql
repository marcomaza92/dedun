-- BUG-05 (DED-56): a purchase remembers the measure each product was bought in.
-- Depends on 20261210120000_record_and_import_purchases.sql.

-- Null means no measure was recorded, which is also true of every line saved
-- before this migration: they are not guessed from lists that may have changed.
alter table public.purchase_lines
  add column measure_id uuid references public.measures (id) on delete set null;

create index purchase_lines_measure_id_idx on public.purchase_lines (measure_id);

grant insert (measure_id) on public.purchase_lines to authenticated;

-- As for list items, a line cannot point at someone else's custom measure.
alter policy "purchase_lines: insert own"
  on public.purchase_lines
  with check (
    exists (select 1 from public.purchases p where p.id = purchase_id)
    and (measure_id is null or exists (select 1 from public.measures m where m.id = measure_id))
  );

-- Same signature as before, so its grants stay. A line without `measure_id`
-- is still accepted.
create or replace function public.create_purchase(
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

  insert into public.purchase_lines
    (purchase_id, product_id, name, category, quantity, unit_price, measure_id)
  select new_id, line.product_id, line.name, line.category, line.quantity, line.unit_price,
         line.measure_id
  from jsonb_to_recordset(p_lines) as line (
    product_id uuid,
    name       text,
    category   text,
    quantity   numeric,
    unit_price numeric,
    measure_id uuid
  );

  return new_id;
end;
$$;
