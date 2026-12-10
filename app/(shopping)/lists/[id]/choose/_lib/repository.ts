import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCatalogEntries, matchedPrices, toMatch, writeMatches, type MatchRow } from "./matches";
import type { BoughtLine, ChoiceData, ItemMeasure, MatchResult, MatchStatus } from "./model";

// Runs as the signed-in user, so row-level security decides what is visible.

/** Enough history to rank by, within what one request returns. */
const HISTORY_LINES = 1000;

type ItemRow = {
  id: string;
  name: string;
  quantity: number;
  unit_price: number | null;
  version: number;
  match_status: MatchStatus;
  measure_id: string | null;
  created_at: string;
  item_matches: MatchRow[];
};

type MeasureRow = {
  id: string;
  name: string;
  kind: ItemMeasure["kind"];
  amount: number | null;
  base_unit: ItemMeasure["baseUnit"];
};

/** `null` when there is no such list, or it belongs to someone else. */
export async function loadChoiceData(
  db: SupabaseClient,
  listId: string,
): Promise<ChoiceData | null> {
  const [list, measures, history] = await Promise.all([
    db
      .from("lists")
      .select(
        "id, list_items(id, name, quantity, unit_price, version, match_status, measure_id, created_at, item_matches(store, product_id, chosen_by))",
      )
      .eq("id", listId)
      .maybeSingle(),
    db.from("measures").select("id, name, kind, amount, base_unit"),
    db
      .from("purchase_lines")
      .select("name, products(barcode)")
      .order("created_at", { ascending: false })
      .limit(HISTORY_LINES),
  ]);
  if (list.error) throw new Error(list.error.message);
  if (measures.error) throw new Error(measures.error.message);
  if (history.error) throw new Error(history.error.message);
  if (!list.data) return null;

  const byId = new Map(
    (measures.data as MeasureRow[]).map((row): [string, ItemMeasure] => [
      row.id,
      {
        name: row.name,
        kind: row.kind,
        amount: row.amount === null ? null : Number(row.amount),
        baseUnit: row.base_unit,
      },
    ]),
  );
  const rows = (list.data as unknown as { list_items: ItemRow[] }).list_items;
  const entries = await loadCatalogEntries(
    db,
    rows.flatMap((row) => row.item_matches.map((match) => match.product_id)),
  );

  return {
    // Same order as the list editor.
    items: [...rows]
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name, "es"))
      .map((row) => ({
        id: row.id,
        name: row.name,
        quantity: Number(row.quantity),
        unitPrice: row.unit_price === null ? null : Number(row.unit_price),
        version: row.version,
        matchStatus: row.match_status,
        measure: (row.measure_id && byId.get(row.measure_id)) || null,
        ...matchedPrices(row.item_matches.map(toMatch), entries),
      })),
    bought: (
      history.data as unknown as { name: string; products?: { barcode: string | null } | null }[]
    ).map((line): BoughtLine => ({ name: line.name, barcode: line.products?.barcode ?? null })),
  };
}

/** Saves what was decided about a product, only if nobody saved it since `version`. */
export async function saveMatch(
  db: SupabaseClient,
  itemId: string,
  version: number,
  change: { match_status: "matched"; unit_price: number } | { match_status: "skipped" },
): Promise<MatchResult> {
  const { data, error } = await db
    .from("list_items")
    .update(change)
    .eq("id", itemId)
    .eq("version", version)
    .select("version");
  if (error) return { status: "failed" };
  const saved = data[0] as { version: number } | undefined;
  if (!saved) return { status: "conflict" };
  // Whatever the item stood for before is no longer true. A new choice is
  // written by `rememberChoice`.
  await writeMatches(db, itemId, []);
  return { status: "saved", version: saved.version };
}
