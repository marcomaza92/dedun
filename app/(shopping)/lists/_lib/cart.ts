import type { SupabaseClient } from "@supabase/supabase-js";
import type { Store } from "./model";

// The cart filled by scanning (`cart_lines`, migration 20261210150000). Shared
// by the scanner, the list editor and "Marcar como comprada".

export type CartLine = {
  id: string;
  /** `null`: in the cart, but not on the list. */
  itemId: string | null;
  name: string;
  barcode: string | null;
  store: Store;
  quantity: number;
  /** The price on the shelf. For something sold by weight, what the label says. */
  unitPrice: number;
};

export type CartRow = {
  id: string;
  item_id: string | null;
  name: string;
  barcode: string | null;
  store: Store;
  quantity: number;
  unit_price: number;
};

export const CART_COLUMNS = "id, item_id, name, barcode, store, quantity, unit_price";

export const toCartLine = (row: CartRow): CartLine => ({
  id: row.id,
  itemId: row.item_id,
  name: row.name,
  barcode: row.barcode,
  store: row.store,
  quantity: Number(row.quantity),
  unitPrice: Number(row.unit_price),
});

export const cartTotal = (cart: readonly CartLine[]) =>
  cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

/** Runs as the signed-in user, so row-level security decides what is visible. */
export async function loadCart(db: SupabaseClient, listId: string): Promise<CartLine[]> {
  const { data, error } = await db
    .from("cart_lines")
    .select(CART_COLUMNS)
    .eq("list_id", listId)
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data as CartRow[]).map(toCartLine);
}

/** One thing as it was bought: a list item, something only in the cart, or both. */
export type Bought<T> = {
  /** `null` for something that is not on the list. */
  item: T | null;
  /** `null` for a list item that was never scanned. */
  line: CartLine | null;
  name: string;
  quantity: number;
  unitPrice: number | null;
};

/**
 * The list as it was bought: every product on it, taking the quantity and shelf
 * price from the cart when it was scanned, then whatever else is in the cart.
 */
export function withCart<
  T extends { id: string; name: string; quantity: number; unitPrice: number | null },
>(items: readonly T[], cart: readonly CartLine[]): Bought<T>[] {
  const byItem = new Map(cart.flatMap((line) => (line.itemId ? [[line.itemId, line]] : [])));
  const listed = new Set(items.map((item) => item.id));
  return [
    ...items.map((item): Bought<T> => {
      const line = byItem.get(item.id) ?? null;
      return {
        item,
        line,
        name: item.name,
        quantity: line?.quantity ?? item.quantity,
        unitPrice: line ? line.unitPrice : item.unitPrice,
      };
    }),
    ...cart
      .filter((line) => !line.itemId || !listed.has(line.itemId))
      .map(
        (line): Bought<T> => ({
          item: null,
          line,
          name: line.name,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
        }),
      ),
  ];
}
