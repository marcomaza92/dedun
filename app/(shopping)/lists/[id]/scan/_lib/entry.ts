import { isBarcode } from "@/lib/stores/parse";
import { STORE_IDS } from "@/lib/stores/types";
import { cleanName, isId, ITEM_NAME_MAX } from "../../../_lib/fields";
import type { Store } from "../../../_lib/model";
import type { CartEntry } from "./model";

// numeric(10,3) and numeric(12,2) in the database.
const QUANTITY_MAX = 9_999_999;
const PRICE_MAX = 9_999_999_999;

export const isScanStore = (value: unknown): value is Store =>
  STORE_IDS.includes(value as Store);

const round = (value: number, decimals: number) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

/**
 * Checks what the browser sent against the limits of the database. `null` when
 * it cannot be saved.
 */
export function parseCartEntry(input: unknown): CartEntry | null {
  if (typeof input !== "object" || input === null) return null;
  const { itemId, addToList, name, barcode, store, quantity, unitPrice } = input as Record<
    string,
    unknown
  >;
  const cleaned = cleanName(name, ITEM_NAME_MAX);
  if (!cleaned || !isScanStore(store) || typeof addToList !== "boolean") return null;
  if (itemId !== null && !isId(itemId)) return null;
  if (barcode !== null && (typeof barcode !== "string" || !isBarcode(barcode))) return null;
  if (typeof quantity !== "number" || !(round(quantity, 3) > 0) || quantity > QUANTITY_MAX) {
    return null;
  }
  if (typeof unitPrice !== "number" || !(unitPrice >= 0) || unitPrice > PRICE_MAX) return null;
  return {
    itemId,
    addToList,
    name: cleaned,
    barcode,
    store,
    quantity: round(quantity, 3),
    unitPrice: round(unitPrice, 2),
  };
}
