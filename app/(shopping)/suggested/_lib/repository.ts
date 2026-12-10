import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPurchases } from "../../dashboard/_lib/repository";
import type { Purchase } from "../../dashboard/_lib/model";
import { sections } from "../../favorites/_lib/derive";
import { loadFavorites } from "../../favorites/_lib/repository";
import { candidates, hasPattern, nextMonth } from "./derive";
import type { NewListRow, StartOption, Suggested } from "./model";
import { defaultFactor, SEASON_CATEGORIES, type SeasonRule } from "./season";

// Runs as the signed-in user, so row-level security decides what is visible.

/** Keeps the request address within limits. */
const CHUNK = 100;

type RuleRow = SeasonRule & { id: string };

/** The user's own rules. Rows with no owner are shared defaults, not theirs. */
async function loadOwnRules(db: SupabaseClient, userId: string): Promise<RuleRow[]> {
  const { data, error } = await db
    .from("season_rules")
    .select("id, category, month, factor")
    .eq("owner_id", userId);
  if (error) throw new Error(error.message);
  return (data as RuleRow[])
    .filter((row) => SEASON_CATEGORIES.includes(row.category))
    .map((row) => ({ ...row, factor: Number(row.factor) }));
}

async function loadMeasureNames(db: SupabaseClient): Promise<Record<string, string>> {
  const { data, error } = await db.from("measures").select("id, name");
  if (error) throw new Error(error.message);
  return Object.fromEntries((data as { id: string; name: string }[]).map((m) => [m.id, m.name]));
}

async function loadStoreCategories(
  db: SupabaseClient,
  purchases: readonly Purchase[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(purchases.flatMap((p) => p.lines.flatMap((line) => line.productId ?? []))),
  ];
  const categories = new Map<string, string>();
  for (let at = 0; at < ids.length; at += CHUNK) {
    const { data, error } = await db
      .from("products")
      .select("id, category")
      .in("id", ids.slice(at, at + CHUNK));
    if (error) throw new Error(error.message);
    for (const row of data as { id: string; category: string | null }[]) {
      if (row.category) categories.set(row.id, row.category);
    }
  }
  return categories;
}

type ListRow = {
  name: string;
  updated_at: string;
  list_items: {
    name: string;
    category: string | null;
    quantity: number;
    measure_id: string | null;
    updated_at: string;
    created_at: string;
  }[];
};

/**
 * The list edited last, among those with products. With no such list (all
 * deleted, or purchases only imported), the last purchase stands in for it.
 */
async function latestList(
  db: SupabaseClient,
  purchases: readonly Purchase[],
): Promise<StartOption | null> {
  const { data, error } = await db
    .from("lists")
    .select(
      "name, updated_at, list_items(name, category, quantity, measure_id, updated_at, created_at)",
    );
  if (error) throw new Error(error.message);

  // Editing a product does not touch the list row, so look at both.
  const editedAt = (list: ListRow) =>
    Math.max(...[list, ...list.list_items].map((row) => Date.parse(row.updated_at)));
  const latest = (data as unknown as ListRow[])
    .filter((list) => list.list_items.length > 0)
    .sort((a, b) => editedAt(b) - editedAt(a))[0];

  if (latest) {
    return {
      kind: "list",
      name: latest.name,
      rows: [...latest.list_items]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((item) => ({
          name: item.name,
          category: item.category ?? "",
          quantity: Number(item.quantity),
          measureId: item.measure_id,
        })),
    };
  }

  // `loadPurchases` returns the latest first.
  const purchase = purchases.find((p) => p.lines.length > 0);
  if (!purchase) return null;
  return {
    kind: "list",
    name: null,
    rows: purchase.lines.map((line) => ({
      name: line.name,
      category: line.category ?? "",
      quantity: line.quantity,
      measureId: line.measureId,
    })),
  };
}

async function favoritesOption(db: SupabaseClient): Promise<StartOption | null> {
  const { pinned, frequent } = sections(await loadFavorites(db));
  const rows: NewListRow[] = [...pinned, ...frequent].map((product) => ({
    name: product.name,
    category: "",
    quantity: 1,
    measureId: null,
  }));
  return rows.length > 0 ? { kind: "favorites", name: null, rows } : null;
}

export async function loadSuggested(
  db: SupabaseClient,
  userId: string,
  now = new Date(),
): Promise<Suggested> {
  const purchases = await loadPurchases(db);
  if (purchases.length === 0) return { kind: "no-purchases" };

  const [rules, categories, measureNames] = await Promise.all([
    loadOwnRules(db, userId),
    loadStoreCategories(db, purchases),
    loadMeasureNames(db),
  ]);
  const found = candidates(purchases, categories, now);
  const options: (StartOption | null)[] =
    found.length > 0
      ? []
      : await Promise.all([latestList(db, purchases), favoritesOption(db)]);

  return {
    kind: "ready",
    month: nextMonth(now).month,
    candidates: found,
    measureNames,
    rules: rules.map(({ category, month, factor }) => ({ category, month, factor })),
    hasPattern: hasPattern(purchases),
    options: options.filter((option): option is StartOption => option !== null),
  };
}

/**
 * Saves the factors that changed. One that is back to its default loses its row.
 * A failure part way through is safe to retry.
 */
export async function saveSeasonRules(
  db: SupabaseClient,
  userId: string,
  changes: readonly SeasonRule[],
): Promise<boolean> {
  const own = await loadOwnRules(db, userId);
  const inserts: (SeasonRule & { owner_id: string })[] = [];
  const deletes: string[] = [];

  for (const { category, month, factor } of changes) {
    const row = own.find((r) => r.category === category && r.month === month);
    if (factor === defaultFactor(category, month)) {
      if (row) deletes.push(row.id);
    } else if (!row) {
      inserts.push({ owner_id: userId, category, month, factor });
    } else if (row.factor !== factor) {
      // Not an upsert: clients may only rewrite `factor`.
      const { error } = await db.from("season_rules").update({ factor }).eq("id", row.id);
      if (error) return false;
    }
  }

  if (deletes.length > 0) {
    const { error } = await db.from("season_rules").delete().in("id", deletes);
    if (error) return false;
  }
  if (inserts.length > 0) {
    const { error } = await db.from("season_rules").insert(inserts);
    if (error) return false;
  }
  return true;
}

/** A new list with these products, all of them or none. Returns its id. */
export async function createListWith(
  db: SupabaseClient,
  name: string,
  rows: readonly NewListRow[],
): Promise<string | null> {
  const list = await db.from("lists").insert({ name }).select("id").single();
  if (list.error) return null;
  const { id } = list.data as { id: string };

  const { error } = await db.from("list_items").insert(
    rows.map((row) => ({
      list_id: id,
      name: row.name,
      category: row.category || null,
      quantity: row.quantity,
      measure_id: row.measureId,
    })),
  );
  if (!error) return id;
  console.error("could not fill the suggested list", error.message);
  await db.from("lists").delete().eq("id", id);
  return null;
}
