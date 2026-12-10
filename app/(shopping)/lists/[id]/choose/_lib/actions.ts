"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createCatalogClient } from "@/lib/catalog/save";
import { normalizeQuery } from "@/lib/pricing/query";
import { BATCH_SIZE, MAX_ITEM_NAME_LENGTH } from "@/lib/pricing/types";
import { getStoreService } from "@/lib/stores";
import { isBarcode } from "@/lib/stores/parse";
import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { createClient } from "@/lib/supabase/server";
import { isId, isVersion } from "../../../_lib/fields";
import type { ChoiceData, MatchResult, ProductRef, RefreshResult, RememberResult } from "./model";
import * as remember from "./remember";
import type { Deps } from "./remember";
import * as repository from "./repository";

// Server actions can be called with anything, so every argument is checked.

/** `numeric(12, 2)` in the database. */
const MAX_PRICE = 9_999_999_999;

async function signedIn(): Promise<{ db: SupabaseClient; userId: string } | null> {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return data.user ? { db, userId: data.user.id } : null;
}

/** Throws on failure, so the screen keeps what it has. */
export async function fetchChoiceData(listId: string): Promise<ChoiceData | null> {
  const session = await signedIn();
  if (!session) throw new Error("Not signed in");
  return isId(listId) ? repository.loadChoiceData(session.db, listId) : null;
}

async function save(
  itemId: string,
  version: number,
  change: Parameters<typeof repository.saveMatch>[3],
): Promise<MatchResult> {
  if (!isId(itemId) || !isVersion(version)) return { status: "failed" };
  try {
    const session = await signedIn();
    if (!session) return { status: "failed" };
    return await repository.saveMatch(session.db, itemId, version, change);
  } catch (error) {
    console.error("could not save the choice", error);
    return { status: "failed" };
  }
}

export async function chooseProduct(
  itemId: string,
  version: number,
  price: number,
): Promise<MatchResult> {
  if (typeof price !== "number" || !(price >= 0 && price <= MAX_PRICE)) {
    return { status: "failed" };
  }
  return save(itemId, version, { match_status: "matched", unit_price: price });
}

export async function skipProduct(itemId: string, version: number): Promise<MatchResult> {
  return save(itemId, version, { match_status: "skipped" });
}

async function withStores<T>(
  what: string,
  fallback: T,
  work: (deps: Deps) => Promise<T>,
): Promise<T> {
  try {
    const session = await signedIn();
    if (!session) return fallback;
    return await work({ ...session, catalog: createCatalogClient(), stores: getStoreService() });
  } catch (error) {
    console.error(`could not ${what}`, error);
    return fallback;
  }
}

function parseRef(input: unknown): ProductRef | null {
  if (typeof input !== "object" || input === null) return null;
  const { store, storeProductId, barcode, query } = input as Record<string, unknown>;
  if (!STORE_IDS.includes(store as StoreId)) return null;
  if (typeof storeProductId !== "string" || !storeProductId || storeProductId.length > 100) {
    return null;
  }
  if (barcode !== null && (typeof barcode !== "string" || !isBarcode(barcode))) return null;
  const text = typeof query === "string" ? normalizeQuery(query) : "";
  if (!text || text.length > MAX_ITEM_NAME_LENGTH) return null;
  return { store: store as StoreId, storeProductId, barcode, query: text };
}

/** Remembers the chosen product and finds it in the other store. Counts against the search limit. */
export async function rememberChoice(itemId: string, ref: ProductRef): Promise<RememberResult> {
  const parsed = parseRef(ref);
  if (!isId(itemId) || !parsed) return { status: "failed" };
  return withStores<RememberResult>("remember the choice", { status: "failed" }, (deps) =>
    remember.rememberChoice(deps, itemId, parsed),
  );
}

/** Takes remembered products and today's prices for up to one batch of items. */
export async function refreshItems(listId: string, itemIds: string[]): Promise<RefreshResult> {
  if (!isId(listId) || !Array.isArray(itemIds) || itemIds.length > BATCH_SIZE) {
    return { status: "failed" };
  }
  if (!itemIds.every(isId)) return { status: "failed" };
  return withStores<RefreshResult>("reprice the list", { status: "failed" }, (deps) =>
    remember.refreshItems(deps, listId, itemIds),
  );
}
