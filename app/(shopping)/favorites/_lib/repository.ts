import type { SupabaseClient } from "@supabase/supabase-js";
import { bestOffer, listsPerProduct, MIN_LISTS, type ListRow, type StoreRow } from "./derive";
import type { FavoriteProduct, FavoriteState } from "./model";

// Runs as the signed-in user, so row-level security decides what is visible.

/** Keeps the request address within limits. */
const CHUNK = 100;

type MarkRow = { product_id: string; pinned: boolean; hidden: boolean };

const stateOf = (mark: MarkRow): FavoriteState =>
  mark.pinned ? "pinned" : mark.hidden ? "hidden" : "none";

/** Every product that is pinned, hidden, or chosen in enough lists. */
export async function loadFavorites(db: SupabaseClient): Promise<FavoriteProduct[]> {
  const [lists, marks] = await Promise.all([
    db.from("lists").select("id, list_items(item_matches(product_id))"),
    db.from("favorites").select("product_id, pinned, hidden"),
  ]);
  if (lists.error) throw new Error(lists.error.message);
  if (marks.error) throw new Error(marks.error.message);

  const counts = listsPerProduct(lists.data as unknown as ListRow[]);
  const states = new Map(
    (marks.data as MarkRow[]).map((mark) => [mark.product_id, stateOf(mark)]),
  );
  const ids = [
    ...new Set([
      ...[...counts].filter(([, count]) => count >= MIN_LISTS).map(([id]) => id),
      ...[...states].filter(([, state]) => state !== "none").map(([id]) => id),
    ]),
  ];

  const rows: (StoreRow & { product_id: string })[] = [];
  for (let at = 0; at < ids.length; at += CHUNK) {
    const { data, error } = await db
      .from("store_products")
      .select(
        "product_id, store, products(name, content_amount, content_unit), price_snapshots(price, fetched_at, sold_by_weight, in_stock)",
      )
      .in("product_id", ids.slice(at, at + CHUNK))
      .order("fetched_at", { referencedTable: "price_snapshots", ascending: false })
      .limit(1, { referencedTable: "price_snapshots" });
    if (error) throw new Error(error.message);
    rows.push(...(data as unknown as (StoreRow & { product_id: string })[]));
  }

  return ids.flatMap((productId) => {
    const own = rows.filter((row) => row.product_id === productId);
    const name = own.find((row) => row.products)?.products?.name;
    if (!name) return [];
    return [
      {
        productId,
        name,
        offer: bestOffer(own),
        lists: counts.get(productId) ?? 0,
        state: states.get(productId) ?? "none",
      },
    ];
  });
}

export async function saveFavorite(
  db: SupabaseClient,
  productId: string,
  state: FavoriteState,
): Promise<boolean> {
  const flags = { pinned: state === "pinned", hidden: state === "hidden" };
  // Not an upsert: clients may not rewrite the key columns, which one needs.
  const update = () => db.from("favorites").update(flags).eq("product_id", productId).select("id");

  const updated = await update();
  if (updated.error) return false;
  // With no row there is nothing to take back.
  if (updated.data.length > 0 || state === "none") return true;

  const { error } = await db.from("favorites").insert({ product_id: productId, ...flags });
  if (!error) return true;
  // Another device added the row in between.
  if (error.code !== "23505") return false;
  const again = await update();
  return !again.error && again.data.length > 0;
}
