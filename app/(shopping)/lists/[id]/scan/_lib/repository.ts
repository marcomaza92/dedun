import type { SupabaseClient } from "@supabase/supabase-js";
import { aliasName } from "@/lib/pricing/query";
import { CART_COLUMNS, loadCart, toCartLine, type CartLine, type CartRow } from "../../../_lib/cart";
import { addItem } from "../../../_lib/repository";
import type { CartChange, CartEntry, SaveCartResult, ScanData, ScanItem } from "./model";

// Runs as the signed-in user, so row-level security decides what is visible.
// Nothing here writes the shared catalog: a typed price stays in the user's cart.

/** `null` when there is no such list, or it belongs to someone else. */
export async function loadScanData(db: SupabaseClient, listId: string): Promise<ScanData | null> {
  const [list, aliases, cart] = await Promise.all([
    db
      .from("lists")
      .select(
        "id, list_items(id, name, category, quantity, unit_price, measure_id, created_at, item_matches(product_id))",
      )
      .eq("id", listId)
      .maybeSingle(),
    db.from("aliases").select("normalized_name, measure_id, product_id"),
    loadCart(db, listId),
  ]);
  if (list.error) throw new Error(list.error.message);
  if (aliases.error) throw new Error(aliases.error.message);
  if (!list.data) return null;

  const rows = (
    list.data as unknown as {
      list_items: {
        id: string;
        name: string;
        category: string | null;
        quantity: number;
        unit_price: number | null;
        measure_id: string | null;
        created_at: string;
        item_matches: { product_id: string }[];
      }[];
    }
  ).list_items;
  const remembered = aliases.data as {
    normalized_name: string;
    measure_id: string | null;
    product_id: string;
  }[];

  const productIds = rows.map((row) => [
    ...row.item_matches.map((match) => match.product_id),
    ...remembered
      .filter((a) => a.normalized_name === aliasName(row.name) && a.measure_id === row.measure_id)
      .map((a) => a.product_id),
  ]);
  const barcodes = await barcodesOf(db, [...new Set(productIds.flat())]);

  return {
    items: rows
      .map((row, index) => ({ row, products: productIds[index] }))
      .sort(
        (a, b) =>
          a.row.created_at.localeCompare(b.row.created_at) ||
          a.row.name.localeCompare(b.row.name, "es"),
      )
      .map(
        ({ row, products }): ScanItem => ({
          id: row.id,
          name: row.name,
          category: row.category ?? "",
          quantity: Number(row.quantity),
          unitPrice: row.unit_price === null ? null : Number(row.unit_price),
          barcodes: [...new Set(products.flatMap((id) => barcodes.get(id) ?? []))],
        }),
      ),
    cart,
  };
}

/** Keeps the request address within limits. */
const CHUNK = 100;

async function barcodesOf(db: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let at = 0; at < ids.length; at += CHUNK) {
    const { data, error } = await db
      .from("products")
      .select("id, barcode")
      .in("id", ids.slice(at, at + CHUNK));
    if (error) throw new Error(error.message);
    for (const row of data as { id: string; barcode: string | null }[]) {
      if (row.barcode) found.set(row.id, row.barcode);
    }
  }
  return found;
}

/** The line this entry would replace: the item's, or the one with the same barcode. */
async function existingLine(
  db: SupabaseClient,
  listId: string,
  { itemId, barcode }: CartEntry,
): Promise<CartLine | null> {
  if (!itemId && !barcode) return null;
  const query = db.from("cart_lines").select(CART_COLUMNS).eq("list_id", listId);
  const { data, error } = await (itemId
    ? query.eq("item_id", itemId)
    : query.eq("barcode", barcode!)
  ).limit(1);
  if (error) throw new Error(error.message);
  const row = (data as CartRow[])[0];
  return row ? toCartLine(row) : null;
}

const columns = (line: Omit<CartLine, "id" | "itemId">) => ({
  name: line.name,
  barcode: line.barcode,
  store: line.store,
  quantity: line.quantity,
  unit_price: line.unitPrice,
});

/**
 * Puts something in the cart. Saving the same thing again corrects its line, so
 * retrying after a lost answer never adds it twice.
 */
export async function saveToCart(
  db: SupabaseClient,
  listId: string,
  entry: CartEntry,
): Promise<SaveCartResult> {
  const previous = await existingLine(db, listId, entry);
  if (previous) {
    const { data, error } = await db
      .from("cart_lines")
      .update(columns(entry))
      .eq("id", previous.id)
      .select(CART_COLUMNS)
      .single();
    if (error) return { status: "failed" };
    return { status: "saved", line: toCartLine(data as CartRow), previous, addedItem: null };
  }

  let addedItem: ScanItem | null = null;
  if (!entry.itemId && entry.addToList) {
    const unit = await db.from("measures").select("id").eq("name", "Unidad").limit(1);
    if (unit.error) return { status: "failed" };
    const added = await addItem(db, listId, {
      name: entry.name,
      category: "",
      quantity: entry.quantity,
      unitPrice: entry.unitPrice,
      measureId: (unit.data as { id: string }[])[0]?.id ?? null,
      split: {},
    });
    if (added.status !== "saved") return { status: "failed" };
    addedItem = {
      id: added.item.id,
      name: entry.name,
      category: "",
      quantity: entry.quantity,
      unitPrice: entry.unitPrice,
      barcodes: [],
    };
  }

  const { data, error } = await db
    .from("cart_lines")
    .insert({ list_id: listId, item_id: addedItem?.id ?? entry.itemId, ...columns(entry) })
    .select(CART_COLUMNS)
    .single();
  if (error) {
    // Take the new product back off the list, so retrying does not add it twice.
    if (addedItem) await db.from("list_items").delete().eq("id", addedItem.id);
    return { status: "failed" };
  }
  return { status: "saved", line: toCartLine(data as CartRow), previous: null, addedItem };
}

/** Takes back the last save: the line, and the list item if it came with it. */
export async function undoCartChange(
  db: SupabaseClient,
  listId: string,
  { line, previous, addedItem }: CartChange,
): Promise<boolean> {
  if (addedItem) {
    // Its cart line goes with it.
    const { error } = await db
      .from("list_items")
      .delete()
      .eq("id", addedItem.id)
      .eq("list_id", listId);
    return !error;
  }
  const query = previous
    ? db.from("cart_lines").update(columns(previous))
    : db.from("cart_lines").delete();
  const { error } = await query.eq("id", line.id).eq("list_id", listId);
  return !error;
}
