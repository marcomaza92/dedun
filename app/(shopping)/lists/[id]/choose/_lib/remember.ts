import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActivity } from "@/lib/activity/record";
import { productKey, saveToCatalog, type Sighting } from "@/lib/catalog/save";
import { CANDIDATES_PER_STORE } from "@/lib/pricing/batch";
import { aliasName } from "@/lib/pricing/query";
import type { StoreOutcome, StoreService } from "@/lib/stores";
import { CORDOBA_CAPITAL, STORE_IDS, type StoreId, type StoreProduct } from "@/lib/stores/types";
import {
  loadCatalogEntries,
  matchedPrices,
  toMatch,
  writeAliases,
  writeMatches,
  type CatalogEntry,
  type Match,
  type MatchRow,
} from "./matches";
import type {
  MatchStatus,
  PriceDates,
  ProductRef,
  RefreshResult,
  RememberResult,
  StorePrices,
} from "./model";

// PTS section 7: remember what was chosen, and take it again without asking.
// Only a remembered product or the exact same barcode is accepted on its own.

export type Deps = {
  /** The signed-in user's client. */
  db: SupabaseClient;
  /** Writes the shared catalog. */
  catalog: SupabaseClient;
  stores: StoreService;
  userId: string;
};

/** The store's product with this code, preferring the exact one asked for. */
function pick(
  outcome: StoreOutcome | undefined,
  barcodes: ReadonlySet<string>,
  storeProductId?: string,
): Sighting | undefined {
  if (outcome?.status !== "ok") return undefined;
  const { products, fetchedAt, seenAt } = outcome.result;
  const usable = (p: StoreProduct) => p.inStock !== false;
  const product =
    products.find((p) => usable(p) && p.storeProductId === storeProductId) ??
    products.find((p) => usable(p) && p.barcode !== null && barcodes.has(p.barcode));
  return product && { product, fetchedAt: seenAt?.[product.storeProductId] ?? fetchedAt };
}

/**
 * The store could not be asked and nothing is saved for this yet: not a failure,
 * and no proof that it stopped selling the product.
 */
function notSynced(outcome: StoreOutcome | undefined, barcodes: ReadonlySet<string>): boolean {
  if (!outcome) return false;
  if (outcome.status === "error") return outcome.error.kind === "not-synced";
  return outcome.result.unsyncedBarcodes?.some((code) => barcodes.has(code)) ?? false;
}

async function searchFor(
  { stores, userId }: Deps,
  store: StoreId,
  query: string,
  storeProductId: string,
): Promise<{ sighting: Sighting | undefined; outcome: StoreOutcome | undefined }> {
  const [outcome] = await stores.search(userId, query, {
    stores: [store],
    limit: CANDIDATES_PER_STORE,
  });
  return { sighting: pick(outcome, new Set(), storeProductId), outcome };
}

/**
 * Saves the product the user just chose, and the same barcode in the other
 * store, so the item can be compared and the name recognised next time. The
 * products are read from the stores again: the browser only says which.
 */
export async function rememberChoice(
  deps: Deps,
  itemId: string,
  ref: ProductRef,
): Promise<RememberResult> {
  const item = await deps.db
    .from("list_items")
    .select("name, measure_id, match_status")
    .eq("id", itemId)
    .maybeSingle();
  if (item.error) throw new Error(item.error.message);
  const row = item.data as {
    name: string;
    measure_id: string | null;
    match_status: MatchStatus;
  } | null;
  if (row?.match_status !== "matched") return { status: "failed" };

  let found: Sighting[] = [];
  const unsynced: StoreId[] = [];
  if (ref.barcode) {
    const barcodes = new Set([ref.barcode]);
    const outcomes = await deps.stores.lookupBarcodes(deps.userId, [ref.barcode]);
    found = outcomes.flatMap((outcome) => {
      const sighting = pick(
        outcome,
        barcodes,
        outcome.store === ref.store ? ref.storeProductId : undefined,
      );
      if (!sighting && notSynced(outcome, barcodes)) unsynced.push(outcome.store);
      return sighting ? [sighting] : [];
    });
  }
  // No barcode, or the store's barcode lookup missed it: repeat the search that showed it.
  if (!found.some((s) => s.product.store === ref.store)) {
    const { sighting } = await searchFor(deps, ref.store, ref.query, ref.storeProductId);
    if (sighting) found.push(sighting);
  }
  // Without the chosen product itself there is nothing true to remember.
  if (!found.some((s) => s.product.store === ref.store)) return { status: "failed" };

  const ids = await saveToCatalog(deps.catalog, found, CORDOBA_CAPITAL.postalCode);
  const prices: StorePrices = {};
  const pricedAt: PriceDates = {};
  const matches = found.flatMap(({ product, fetchedAt }): Match[] => {
    const productId = ids.get(productKey(product.store, product.storeProductId));
    if (!productId) return [];
    prices[product.store] = product.price;
    pricedAt[product.store] = fetchedAt;
    return [
      { store: product.store, productId, chosenBy: product.store === ref.store ? "user" : "auto" },
    ];
  });
  await writeMatches(deps.db, itemId, matches);
  await writeAliases(deps.db, { name: row.name, measureId: row.measure_id }, matches);
  await recordActivity(
    deps.db,
    "selected",
    matches.filter((m) => m.chosenBy === "user").map((m) => m.productId),
  );
  return {
    status: "remembered",
    prices,
    pricedAt,
    unsynced: unsynced.filter((store) => prices[store] === undefined),
  };
}

type ItemRow = {
  id: string;
  name: string;
  measure_id: string | null;
  unit_price: number | null;
  version: number;
  match_status: MatchStatus;
  item_matches: MatchRow[];
};

type AliasRow = {
  normalized_name: string;
  measure_id: string | null;
  store: StoreId;
  product_id: string;
};

type Target = {
  item: ItemRow;
  /** What the item is known to be, before asking the stores. */
  known: Match[];
  /** True for an item that has no product yet and takes the remembered one. */
  fromMemory: boolean;
};

/**
 * Reprices what is already known, without asking the user anything:
 * - a product with no choice yet takes the one remembered for its name and measure;
 * - a chosen product whose prices are from before today gets today's.
 *
 * Products nothing is known about are left to be chosen.
 */
export async function refreshItems(
  deps: Deps,
  listId: string,
  itemIds: readonly string[],
): Promise<RefreshResult> {
  const [items, aliases] = await Promise.all([
    deps.db
      .from("list_items")
      .select(
        "id, name, measure_id, unit_price, version, match_status, item_matches(store, product_id, chosen_by)",
      )
      .eq("list_id", listId)
      .in("id", [...itemIds]),
    deps.db.from("aliases").select("normalized_name, measure_id, store, product_id"),
  ]);
  if (items.error) throw new Error(items.error.message);
  if (aliases.error) throw new Error(aliases.error.message);

  const candidates = (items.data as unknown as ItemRow[]).flatMap((item): Target[] => {
    if (item.match_status === "matched") {
      const known = item.item_matches.map(toMatch);
      return known.length > 0 ? [{ item, known, fromMemory: false }] : [];
    }
    if (item.match_status === "skipped") return [];
    const name = aliasName(item.name);
    const known = (aliases.data as AliasRow[])
      .filter((a) => a.normalized_name === name && a.measure_id === item.measure_id)
      .map((a): Match => ({ store: a.store, productId: a.product_id, chosenBy: "auto" }));
    return known.length > 0 ? [{ item, known, fromMemory: true }] : [];
  });
  const entries = await loadCatalogEntries(
    deps.db,
    candidates.flatMap((t) => t.known.map((m) => m.productId)),
  );
  const targets = candidates.filter((t) => t.fromMemory || matchedPrices(t.known, entries).outdated);
  if (targets.length === 0) return { status: "done", failed: 0 };

  const entriesOf = (match: Match): CatalogEntry[] =>
    entries.filter((e) => e.productId === match.productId);
  const barcodesOf = (target: Target) =>
    new Set(target.known.flatMap(entriesOf).flatMap((e) => (e.barcode ? [e.barcode] : [])));

  // All barcodes in one go: Carrefour takes several per request.
  const wanted = [...new Set(targets.flatMap((t) => [...barcodesOf(t)]))];
  const outcomes = wanted.length > 0 ? await deps.stores.lookupBarcodes(deps.userId, wanted) : [];

  const results = [];
  for (const target of targets) {
    const barcodes = barcodesOf(target);
    const seen: Sighting[] = [];
    /** Stores that could not say whether they still sell it. */
    const silent = new Set<StoreId>();
    /** The silent ones that only lack a synced price. */
    const unsynced = new Set<StoreId>();
    for (const store of STORE_IDS) {
      const match = target.known.find((m) => m.store === store);
      const entry = match && entriesOf(match).find((e) => e.store === store);
      if (barcodes.size > 0) {
        const outcome = outcomes.find((o) => o.store === store);
        const sighting = pick(outcome, barcodes, entry?.storeProductId);
        if (sighting) seen.push(sighting);
        else if (notSynced(outcome, barcodes)) {
          silent.add(store);
          unsynced.add(store);
        } else if (outcome?.status !== "ok") silent.add(store);
      } else if (entry) {
        // No barcode to look up: search the name. Not finding it proves nothing.
        const { sighting, outcome } = await searchFor(
          deps,
          store,
          target.item.name,
          entry.storeProductId,
        );
        if (sighting) seen.push(sighting);
        else {
          silent.add(store);
          if (notSynced(outcome, barcodes)) unsynced.add(store);
        }
      }
    }
    results.push({ target, seen, silent, unsynced });
  }

  const ids = await saveToCatalog(
    deps.catalog,
    results.flatMap((r) => r.seen),
    CORDOBA_CAPITAL.postalCode,
  );

  let failed = 0;
  for (const { target, seen, silent, unsynced } of results) {
    const { item, known, fromMemory } = target;
    if (seen.length === 0 && silent.size > 0) {
      if (silent.size > unsynced.size) failed++;
      continue;
    }
    // Remembered, but neither store sells it any more: the user has to choose.
    if (seen.length === 0 && fromMemory) continue;

    const picked = known.find((m) => m.chosenBy === "user")?.store;
    const matches = seen.flatMap(({ product }): Match[] => {
      const productId = ids.get(productKey(product.store, product.storeProductId));
      if (!productId) return [];
      const chosenBy = product.store === picked ? "user" : "auto";
      return [{ store: product.store, productId, chosenBy }];
    });
    // A store that did not answer keeps what it had. So does one that only lacks
    // a synced price, remembered products included: its last price is still known.
    matches.push(
      ...known.filter((m) => unsynced.has(m.store) || (!fromMemory && silent.has(m.store))),
    );

    // The price of the store the user picked, else the cheaper one. If the
    // picked store did not answer, the old price stands.
    const price =
      picked && silent.has(picked)
        ? undefined
        : (seen.find((s) => s.product.store === picked)?.product.price ??
          (seen.length > 0 ? Math.min(...seen.map((s) => s.product.price)) : undefined));

    if (fromMemory || (price !== undefined && price !== Number(item.unit_price))) {
      const { data, error } = await deps.db
        .from("list_items")
        .update({ match_status: "matched", ...(price !== undefined && { unit_price: price }) })
        .eq("id", item.id)
        .eq("version", item.version)
        .select("id");
      if (error) {
        failed++;
        continue;
      }
      // Edited somewhere else meanwhile: leave their change alone.
      if (data.length === 0) continue;
    }
    await writeMatches(deps.db, item.id, matches);
    // A remembered product just joined this list; a new price is not news.
    if (fromMemory) {
      await recordActivity(deps.db, "added", matches.map((m) => m.productId));
    }
  }
  return { status: "done", failed };
}
