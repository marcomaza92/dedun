import { parseSizeFromName } from "@/lib/measures";
import type { CartLine } from "../../../_lib/cart";
import type { ScanItem } from "./model";

// Which product on the list was just scanned. A barcode is certain; a name is a
// good guess, which the user sees ("Está en tu lista") before saving.

/**
 * Labels printed by the shop's scale: EAN-13 starting with 2. The number means
 * nothing outside that shop, so no store is asked about it.
 */
export const isWeighed = (barcode: string) => /^2\d{12}$/.test(barcode);

const FILLER = new Set(["de", "del", "la", "las", "el", "los", "y", "con", "en", "por", "x"]);

/** A size written in a name ("1 L", "x 500 Grs", "900ml"), left out when comparing words. */
const SIZE =
  /\b(?:x\s*)?\d+(?:[.,]\d+)?\s*(?:kilos?|kgs?|gramos|grs?|g|litros?|lts?|l|ml|cc|cm3|unidades|unid|uni|un|u|mts?|m)?\b/g;

function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(SIZE, " ")
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !FILLER.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/** Both names say a size and the sizes differ. */
function otherSize(a: string, b: string): boolean {
  const first = parseSizeFromName(a);
  const second = parseSizeFromName(b);
  if (first.status !== "known" || second.status !== "known") return false;
  return (
    first.total.unit !== second.total.unit ||
    Math.abs(first.total.amount - second.total.amount) > first.total.amount * 0.01
  );
}

/**
 * How well a product name answers to what was typed on the list: the number of
 * typed words, or 0 for no match. Every typed word must be there, and both must
 * start with the same one, so "leche" is not "dulce de leche".
 */
export function nameScore(typed: string, product: string): number {
  const wanted = words(typed);
  const found = words(product);
  if (wanted.length === 0 || wanted[0] !== found[0]) return 0;
  if (!wanted.every((word) => found.includes(word))) return 0;
  return otherSize(typed, product) ? 0 : wanted.length;
}

export type OnList = { item: ScanItem | null; line: CartLine | null };

/**
 * What a scanned product already is: a line in the cart (scanned before), or a
 * list item still to be picked up, found by barcode and then by name.
 */
export function findOnList(
  items: readonly ScanItem[],
  cart: readonly CartLine[],
  scanned: { barcode: string; name: string | null },
): OnList {
  const line = cart.find((l) => l.barcode === scanned.barcode);
  if (line) return { item: items.find((i) => i.id === line.itemId) ?? null, line };

  // An item already in the cart under another code is another product.
  const pending = items.filter((item) => !cart.some((l) => l.itemId === item.id));
  const byBarcode = pending.find((item) => item.barcodes.includes(scanned.barcode));
  if (byBarcode) return { item: byBarcode, line: null };

  const name = scanned.name;
  const byName = name
    ? pending
        .map((item) => ({ item, score: nameScore(item.name, name) }))
        .filter((candidate) => candidate.score > 0)
        .sort((a, b) => b.score - a.score)[0]
    : undefined;
  return { item: byName?.item ?? null, line: null };
}

/** Categories whose products are usually weighed come first among the suggestions. */
const OFTEN_WEIGHED = new Set(["Frescos", "Verdulería", "Carnes", "Lácteos", "Panadería"]);
const SUGGESTIONS = 4;

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/** The list item typed or tapped for a weighed product, if it names one. */
export const itemNamed = (items: readonly ScanItem[], typed: string) =>
  items.find((item) => plain(item.name) === plain(typed)) ?? null;

/** Products still to be picked up, offered as answers to "¿Qué es?". */
export function suggestions(
  items: readonly ScanItem[],
  cart: readonly CartLine[],
  typed: string,
): ScanItem[] {
  const pending = items.filter((item) => !cart.some((line) => line.itemId === item.id));
  // Once one is picked, keep offering the others, so changing the answer is one tap.
  const query = itemNamed(pending, typed) ? "" : plain(typed);
  const rank = (item: ScanItem) => (OFTEN_WEIGHED.has(item.category) ? 0 : 1);
  const found = pending
    .filter((item) => plain(item.name).includes(query))
    .sort((a, b) => rank(a) - rank(b));
  const picked = itemNamed(pending, typed);
  const shown = found.slice(0, SUGGESTIONS);
  return picked && !shown.includes(picked) ? [picked, ...shown.slice(0, -1)] : shown;
}
