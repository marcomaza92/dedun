"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getStoreService } from "@/lib/stores";
import { isBarcode } from "@/lib/stores/parse";
import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { createClient } from "@/lib/supabase/server";
import { isId, isVersion } from "../../../_lib/fields";
import type { ChoiceData, LookupResult, MatchResult } from "./model";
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

/** The price of the same barcode in another store. Counts against the search limit. */
export async function findInStore(barcode: string, store: StoreId): Promise<LookupResult> {
  if (typeof barcode !== "string" || !isBarcode(barcode) || !STORE_IDS.includes(store)) {
    return { status: "failed" };
  }
  try {
    const session = await signedIn();
    if (!session) return { status: "failed" };
    const [outcome] = await getStoreService().lookupBarcodes(session.userId, [barcode], {
      stores: [store],
    });
    if (outcome?.status !== "ok") return { status: "failed" };
    const product = outcome.result.products.find(
      (found) => found.barcode === barcode && found.inStock !== false,
    );
    return product ? { status: "found", price: product.price } : { status: "missing" };
  } catch (error) {
    console.error("could not look the barcode up", error);
    return { status: "failed" };
  }
}
