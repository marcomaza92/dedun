import { pricePerBaseUnit, type BaseUnit } from "@/lib/measures";
import type { StoreId } from "@/lib/stores/types";
import type { FavoriteProduct, Offer } from "./model";

// PTS section 8: a product becomes a favorite after being chosen in 2 or more
// lists. Users can pin or hide any product.

export const MIN_LISTS = 2;

export type ListRow = { list_items: { item_matches: { product_id: string }[] }[] };

/** In how many lists each product is chosen. Twice in one list counts once. */
export function listsPerProduct(lists: readonly ListRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const list of lists) {
    const chosen = new Set(
      list.list_items.flatMap((item) => item.item_matches.map((match) => match.product_id)),
    );
    for (const id of chosen) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** A product in one store, with the latest price anyone saw there. */
export type StoreRow = {
  store: StoreId;
  products: {
    name: string;
    content_amount: number | null;
    content_unit: BaseUnit | null;
  } | null;
  price_snapshots: {
    price: number;
    fetched_at: string;
    sold_by_weight?: boolean;
    in_stock?: boolean | null;
  }[];
};

/**
 * The cheapest of the latest prices, one per store. A store that is out of
 * stock only counts when no other has the product.
 */
export function bestOffer(rows: readonly StoreRow[]): Offer | null {
  // One product can have several codes in a store: take the one seen last.
  const latest = new Map<StoreId, { row: StoreRow; snapshot: StoreRow["price_snapshots"][number] }>();
  for (const row of rows) {
    const snapshot = row.price_snapshots[0];
    if (!snapshot) continue;
    const seen = latest.get(row.store);
    if (!seen || Date.parse(snapshot.fetched_at) > Date.parse(seen.snapshot.fetched_at)) {
      latest.set(row.store, { row, snapshot });
    }
  }
  const all = [...latest.values()];
  const inStock = all.filter(({ snapshot }) => snapshot.in_stock !== false);
  const best = (inStock.length > 0 ? inStock : all).sort(
    (a, b) => Number(a.snapshot.price) - Number(b.snapshot.price),
  )[0];
  if (!best) return null;

  const price = Number(best.snapshot.price);
  const product = best.row.products;
  let unitPrice: Offer["unitPrice"] = null;
  if (best.snapshot.sold_by_weight) {
    // The shelf price already is per kilogram.
    unitPrice = { price, per: "kg" };
  } else if (product?.content_amount && product.content_unit) {
    const total = { amount: Number(product.content_amount), unit: product.content_unit };
    unitPrice = pricePerBaseUnit(price, {
      status: "known",
      packCount: 1,
      each: total,
      total,
      source: "structured",
      soldByWeight: false,
    });
  }
  return { store: best.row.store, price, unitPrice };
}

const byUse = (a: FavoriteProduct, b: FavoriteProduct) =>
  b.lists - a.lists || a.name.localeCompare(b.name, "es");

/** What each part of the screen shows. */
export function sections(products: readonly FavoriteProduct[]) {
  return {
    pinned: products.filter((p) => p.state === "pinned").sort(byUse),
    frequent: products.filter((p) => p.state === "none" && p.lists >= MIN_LISTS).sort(byUse),
    hidden: products
      .filter((p) => p.state === "hidden")
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
  };
}
