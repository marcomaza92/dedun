import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import type { ItemPricing } from "./types";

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
 * saved or the text changed, otherwise only those that failed. Empty means done.
 */
export function storesToAsk(query: string, saved: ItemPricing | undefined): StoreId[] {
  if (!saved || saved.query !== query) return [...STORE_IDS];
  return STORE_IDS.filter((store) => saved.stores[store]?.status !== "ok");
}
