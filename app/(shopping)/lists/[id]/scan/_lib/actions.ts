"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createCatalogClient } from "@/lib/catalog/save";
import { getStoreService } from "@/lib/stores";
import { isBarcode } from "@/lib/stores/parse";
import { createClient } from "@/lib/supabase/server";
import { toCartLine, type CartLine } from "../../../_lib/cart";
import { isId } from "../../../_lib/fields";
import type { Store } from "../../../_lib/model";
import { isScanStore, parseCartEntry } from "./entry";
import { lookUp } from "./lookup";
import type { CartChange, CartEntry, Lookup, SaveCartResult, ScanData } from "./model";
import * as repository from "./repository";
import { createSources } from "./sources";

// Server actions can be called with anything, so every argument is checked.

async function signedIn(): Promise<{ db: SupabaseClient; userId: string } | null> {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return data.user ? { db, userId: data.user.id } : null;
}

/** Throws on failure, so the screen keeps what it has. */
export async function fetchScanData(listId: string): Promise<ScanData | null> {
  const session = await signedIn();
  if (!session) throw new Error("Not signed in");
  return isId(listId) ? repository.loadScanData(session.db, listId) : null;
}

/** Asking Carrefour counts against the user's search limit. */
export async function lookUpBarcode(barcode: string, store: Store): Promise<Lookup> {
  if (typeof barcode !== "string" || !isBarcode(barcode) || !isScanStore(store)) {
    return { status: "failed" };
  }
  try {
    const session = await signedIn();
    if (!session) return { status: "failed" };
    const sources = createSources({
      ...session,
      catalog: createCatalogClient(),
      stores: getStoreService(),
    });
    return await lookUp(sources, barcode, store, new Date(), (error) =>
      console.error("barcode lookup", error),
    );
  } catch (error) {
    console.error("could not look up the barcode", error);
    return { status: "failed" };
  }
}

export async function saveToCart(listId: string, entry: CartEntry): Promise<SaveCartResult> {
  const parsed = parseCartEntry(entry);
  if (!isId(listId) || !parsed) return { status: "failed" };
  try {
    const session = await signedIn();
    if (!session) return { status: "failed" };
    return await repository.saveToCart(session.db, listId, parsed);
  } catch (error) {
    console.error("could not save to the cart", error);
    return { status: "failed" };
  }
}

/** A line as the browser sends it back, checked like any other input. */
function parseLine(input: CartLine | null | undefined): CartLine | null {
  if (!input || !isId(input.id)) return null;
  const entry = parseCartEntry({ ...input, addToList: false });
  return (
    entry &&
    toCartLine({
      id: input.id,
      item_id: entry.itemId,
      name: entry.name,
      barcode: entry.barcode,
      store: entry.store,
      quantity: entry.quantity,
      unit_price: entry.unitPrice,
    })
  );
}

export async function undoCartChange(listId: string, change: CartChange): Promise<boolean> {
  const line = parseLine(change?.line);
  const previous = change?.previous ? parseLine(change.previous) : null;
  const addedItem = change?.addedItem ?? null;
  if (!isId(listId) || !line || (change.previous && !previous)) return false;
  if (addedItem && !isId(addedItem.id)) return false;
  try {
    const session = await signedIn();
    if (!session) return false;
    return await repository.undoCartChange(session.db, listId, {
      status: "saved",
      line,
      previous,
      addedItem,
    });
  } catch (error) {
    console.error("could not undo", error);
    return false;
  }
}
