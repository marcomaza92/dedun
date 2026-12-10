import { ITEM_NAME_MAX, parsePrice } from "../../../_lib/fields";
import type { Store } from "../../../_lib/model";
import { priceHint, priceText } from "./copy";
import { findOnList, isWeighed, itemNamed } from "./match";
import type { CartEntry, Lookup, ScanData } from "./model";

/** What is on screen between a scan and "Poner en el carrito". */
export type Draft = {
  barcode: string;
  /** `known`: we have its name. `unknown`: the user types it. `weighed`: a scale label. */
  kind: "known" | "unknown" | "weighed";
  /** The lookup could not be made, which is not the same as "not found". */
  lookupFailed: boolean;
  name: string;
  /** What is known online. Only for a known product. */
  hint: string;
  /** The list item it was recognised as. */
  itemId: string | null;
  /** Scanned before: saving corrects that line. */
  inCart: boolean;
  /** As typed. */
  price: string;
  quantity: number;
  addToList: boolean;
};

/** `result` is `null` for a scale label, which is never looked up. */
export function draftFor(
  barcode: string,
  result: Lookup | null,
  { items, cart }: ScanData,
  store: Store,
): Draft {
  const found = result?.status === "found" ? result : null;
  const { item, line } = findOnList(items, cart, { barcode, name: found?.name ?? null });
  // A price already confirmed on the shelf beats the online one.
  const price = line?.unitPrice ?? found?.prices[store]?.price;
  const draft: Draft = {
    barcode,
    kind: "known",
    lookupFailed: result?.status === "failed",
    name: found?.name.slice(0, ITEM_NAME_MAX) ?? line?.name ?? item?.name ?? "",
    hint: found ? priceHint(found.prices, store) : "",
    itemId: item?.id ?? null,
    inCart: line !== null,
    price: price === undefined ? "" : priceText(price),
    quantity: line?.quantity ?? item?.quantity ?? 1,
    addToList: true,
  };
  if (isWeighed(barcode)) {
    // The label's price is for the whole pack.
    return { ...draft, kind: "weighed", quantity: 1 };
  }
  return found ? draft : { ...draft, kind: "unknown" };
}

export type DraftErrors = { name?: string; price?: string };

/** The line to save, or what is missing. */
export function toEntry(
  draft: Draft,
  { items, cart }: ScanData,
  store: Store,
): { entry: CartEntry } | { errors: DraftErrors } {
  const name = draft.name.trim();
  const price = parsePrice(draft.price);
  const errors: DraftErrors = {};
  if (!name) errors.name = "Escribí qué es.";
  if (typeof price !== "number") {
    errors.price =
      draft.kind === "weighed"
        ? "Escribí el precio de la etiqueta."
        : "Escribí el precio que ves en la góndola.";
  }
  if (errors.name || typeof price !== "number") return { errors };

  let item = items.find((i) => i.id === draft.itemId) ?? null;
  // A typed name decides which list item it is.
  if (draft.kind !== "known" && !draft.inCart) {
    const pending = items.filter((i) => !cart.some((line) => line.itemId === i.id));
    item =
      itemNamed(pending, name) ??
      (draft.kind === "unknown" ? findOnList(pending, [], { barcode: "", name }).item : null);
  }
  return {
    entry: {
      itemId: item?.id ?? null,
      // Only a known product that is new to both the list and the cart offers this.
      addToList: draft.kind === "known" && !item && !draft.inCart && draft.addToList,
      name: (item?.name ?? name).slice(0, ITEM_NAME_MAX),
      barcode: draft.barcode,
      store,
      quantity: draft.quantity,
      unitPrice: price,
    },
  };
}
