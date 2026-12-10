import type { SupabaseClient } from "@supabase/supabase-js";
import { aliasName } from "@/lib/pricing/query";
import type { StoreId } from "@/lib/stores/types";
import type { PriceDates, StorePrices } from "./model";

// Which store products a list item stands for (`item_matches`), what the user
// calls them (`aliases`), and the catalog rows behind both. Runs as the
// signed-in user.

export type Match = {
  store: StoreId;
  productId: string;
  /** `user` is the product picked by hand; `auto` came from memory or a barcode. */
  chosenBy: "user" | "auto";
};

export type MatchRow = { store: StoreId; product_id: string; chosen_by: Match["chosenBy"] };

export const toMatch = (row: MatchRow): Match => ({
  store: row.store,
  productId: row.product_id,
  chosenBy: row.chosen_by,
});

/** A product in one store, with the latest price anyone saw. */
export type CatalogEntry = {
  productId: string;
  store: StoreId;
  storeProductId: string;
  barcode: string | null;
  price: number | null;
  fetchedAt: string | null;
};

/** Keeps the request address within limits. */
const CHUNK = 100;

export async function loadCatalogEntries(
  db: SupabaseClient,
  productIds: readonly string[],
): Promise<CatalogEntry[]> {
  const ids = [...new Set(productIds)];
  const entries: CatalogEntry[] = [];
  for (let at = 0; at < ids.length; at += CHUNK) {
    const { data, error } = await db
      .from("store_products")
      .select("product_id, store, store_product_id, products(barcode), price_snapshots(price, fetched_at)")
      .in("product_id", ids.slice(at, at + CHUNK))
      .order("fetched_at", { referencedTable: "price_snapshots", ascending: false })
      .limit(1, { referencedTable: "price_snapshots" });
    if (error) throw new Error(error.message);
    const rows = data as unknown as {
      product_id: string;
      store: StoreId;
      store_product_id: string;
      products: { barcode: string | null } | null;
      price_snapshots: { price: number; fetched_at: string }[];
    }[];
    for (const row of rows) {
      const latest = row.price_snapshots[0];
      entries.push({
        productId: row.product_id,
        store: row.store,
        storeProductId: row.store_product_id,
        barcode: row.products?.barcode ?? null,
        price: latest ? Number(latest.price) : null,
        fetchedAt: latest?.fetched_at ?? null,
      });
    }
  }
  return entries;
}

/** The newest price of each matched product in its store, and whether any is from before today. */
export function matchedPrices(
  matches: readonly Match[],
  entries: readonly CatalogEntry[],
  now = new Date(),
): { prices: StorePrices; pricedAt: PriceDates; outdated: boolean } {
  const today = now.toISOString().slice(0, 10);
  const prices: StorePrices = {};
  const pricedAt: PriceDates = {};
  let outdated = false;
  for (const match of matches) {
    // One product can have several codes in a store: take the one seen last.
    const latest = entries
      .filter((e) => e.productId === match.productId && e.store === match.store && e.fetchedAt)
      .sort((a, b) => Date.parse(b.fetchedAt!) - Date.parse(a.fetchedAt!))[0];
    if (latest?.price != null) {
      prices[match.store] = latest.price;
      pricedAt[match.store] = latest.fetchedAt!;
    }
    if (!latest || new Date(latest.fetchedAt!).toISOString().slice(0, 10) < today) outdated = true;
  }
  return { prices, pricedAt, outdated };
}

/** Replaces what an item stands for. An empty list forgets it. */
export async function writeMatches(
  db: SupabaseClient,
  itemId: string,
  matches: readonly Match[],
): Promise<void> {
  // Delete and insert: clients may not rewrite the key columns, which an upsert needs.
  const cleared = await db.from("item_matches").delete().eq("item_id", itemId);
  if (cleared.error) throw new Error(cleared.error.message);
  if (matches.length === 0) return;
  const { error } = await db.from("item_matches").insert(
    matches.map((match) => ({
      item_id: itemId,
      store: match.store,
      product_id: match.productId,
      chosen_by: match.chosenBy,
    })),
  );
  if (error) throw new Error(error.message);
}

/** Remembers "typed name + measure → product" for later lists. */
export async function writeAliases(
  db: SupabaseClient,
  item: { name: string; measureId: string | null },
  matches: readonly Match[],
): Promise<void> {
  const name = aliasName(item.name);
  const query = db.from("aliases").delete().eq("normalized_name", name);
  const cleared = await (item.measureId
    ? query.eq("measure_id", item.measureId)
    : query.is("measure_id", null));
  if (cleared.error) throw new Error(cleared.error.message);
  if (matches.length === 0) return;
  const { error } = await db.from("aliases").insert(
    matches.map((match) => ({
      normalized_name: name,
      measure_id: item.measureId,
      store: match.store,
      product_id: match.productId,
    })),
  );
  if (error) throw new Error(error.message);
}
