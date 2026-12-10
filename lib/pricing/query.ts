import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import type { ItemPricing, StoreResult } from "./types";

/** The sync runs about daily, so a saved price older than this may have a newer one. */
const RECHECK_SAVED_MS = 24 * 60 * 60 * 1000;

export const isNotSynced = (result: StoreResult | undefined): boolean =>
  result?.status === "error" && result.kind === "not-synced";

/** A saved price old enough that a newer one may have been synced since. */
export const isStale = (result: StoreResult | undefined, now = Date.now()): boolean =>
  result?.status === "ok" &&
  !!result.saved &&
  now - Date.parse(result.fetchedAt) > RECHECK_SAVED_MS;

/** The text that is searched: trimmed, with runs of spaces collapsed. */
export function normalizeQuery(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** The key a remembered product is saved under (`aliases.normalized_name`). */
export function aliasName(name: string): string {
  return normalizeQuery(name).toLowerCase();
}

/**
 * Stores that still need an answer for this item: all of them when nothing is
 * saved or the text changed, otherwise those that failed, had nothing synced
 * yet, or answered with a saved price that may have been updated. Empty means done.
 */
export function storesToAsk(query: string, saved: ItemPricing | undefined): StoreId[] {
  if (!saved || saved.query !== query) return [...STORE_IDS];
  return STORE_IDS.filter(
    (store) => saved.stores[store]?.status !== "ok" || isStale(saved.stores[store]),
  );
}
