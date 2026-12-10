import {
  parseSizeFromName,
  pricePerBaseUnit,
  resolveProductSize,
  type BaseUnit,
  type ComparisonUnit,
  type ProductSize,
  type Quantity,
  type UnitPrice,
} from "@/lib/measures";
import { STORE_IDS, type StoreId, type StoreProduct } from "@/lib/stores/types";
import type { BoughtLine, ItemMeasure } from "./model";

// PTS section 7: from the candidates of both stores, the top five popular
// brands and the top five cheapest. Pure, so it can be tested.

export const TOP = 5;

export type Option = {
  key: string;
  product: StoreProduct;
  size: ProductSize;
  /** `null` when the size is unknown: left out of the cheapest ranking. */
  unitPrice: UnitPrice | null;
  timesBought: number;
  /** "500 g" when the list asks for a size and this product has another one. */
  otherSize: string | null;
};

export type Options = {
  popular: Option[];
  cheapest: Option[];
  /** What the cheapest list is ranked by. `null` when no size could be read. */
  per: ComparisonUnit | null;
};

export const optionKey = (product: Pick<StoreProduct, "store" | "storeProductId">) =>
  `${product.store}:${product.storeProductId}`;

/** Lower case, no accents, single spaces. */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Good enough for matching "huevos" with "Huevo". */
const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);

const words = (text: string) => fold(text).split(/[^a-z0-9]+/).filter(Boolean);

/** The first real word of the search text: what the product is. */
export function headWord(query: string): string | null {
  const word = words(query).find((w) => w.length >= 3 && !/\d/.test(w));
  return word ? singular(word) : null;
}

/**
 * Drops what only mentions the search word in passing. A store with a category
 * named exactly like the word ("Huevos") keeps only that category, which keeps
 * toys and Easter eggs out. Nothing matching at all means the stores found it
 * some other way, so everything stays.
 */
function relevant(query: string, products: StoreProduct[]): StoreProduct[] {
  const head = headWord(query);
  if (!head) return products;
  const named = products.filter((product) =>
    words(`${product.name} ${product.brand ?? ""}`).some((word) => word.startsWith(head)),
  );
  if (named.length === 0) return products;
  const inCategory = (product: StoreProduct) =>
    product.categories.some((category) => singular(fold(category)) === head);
  const categorized = new Set(named.filter(inCategory).map((product) => product.store));
  return named.filter((product) => !categorized.has(product.store) || inCategory(product));
}

/**
 * The size the list asks for: written in the name ("Yerba 1 kg"), or given by a
 * fixed measure such as Maple. "Unidad" asks for no particular size.
 */
export function wantedSize(name: string, measure: ItemMeasure | null): Quantity | null {
  const written = parseSizeFromName(name);
  if (written.status === "known") return written.total;
  if (measure?.kind !== "fixed" || !measure.amount || !measure.baseUnit) return null;
  if (measure.baseUnit === "unit" && measure.amount === 1) return null;
  return { amount: measure.amount, unit: measure.baseUnit };
}

const decimal = (value: number) => value.toLocaleString("es-AR", { maximumFractionDigits: 3 });

export function sizeLabel({ amount, unit }: Quantity): string {
  if (unit === "g") return amount >= 1000 ? `${decimal(amount / 1000)} kg` : `${decimal(amount)} g`;
  if (unit === "ml") return amount >= 1000 ? `${decimal(amount / 1000)} L` : `${decimal(amount)} ml`;
  if (unit === "m") return `${decimal(amount)} m`;
  return `${decimal(amount)} u.`;
}

function timesBought(product: StoreProduct, bought: readonly BoughtLine[]): number {
  const name = fold(product.name);
  return bought.filter(
    (line) =>
      (line.barcode !== null && line.barcode === product.barcode) || fold(line.name) === name,
  ).length;
}

/** First of each store, then the second of each, and so on. */
function interleave(byStore: Option[][]): Option[] {
  const longest = Math.max(0, ...byStore.map((list) => list.length));
  return Array.from({ length: longest }, (_, at) =>
    byStore.flatMap((list) => (list[at] ? [list[at]] : [])),
  ).flat();
}

function firstOfEach(options: Option[], keys: (option: Option) => (string | null)[]): Option[] {
  const seen = new Set<string>();
  return options.filter((option) => {
    const own = keys(option).filter((key) => key !== null);
    if (own.some((key) => seen.has(key))) return false;
    own.forEach((key) => seen.add(key));
    return true;
  });
}

function mostCommonUnit(options: Option[]): BaseUnit | null {
  const counts = new Map<BaseUnit, number>();
  for (const { size } of options) {
    if (size.status === "known") {
      counts.set(size.total.unit, (counts.get(size.total.unit) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function buildOptions({
  query,
  itemName = query,
  measure,
  products,
  bought,
}: {
  /** What was searched. */
  query: string;
  /** The product as written on the list, when the search used other words. */
  itemName?: string;
  measure: ItemMeasure | null;
  /** Each store's candidates, in the store's own order. */
  products: StoreProduct[];
  bought: readonly BoughtLine[];
}): Options {
  // A size typed in a new search wins over the one on the list.
  const wanted = wantedSize(query, null) ?? wantedSize(itemName, measure);
  const options: Option[] = relevant(
    query,
    products.filter((product) => product.inStock !== false),
  ).map((product) => {
    const size = resolveProductSize({ name: product.name, structured: product.structuredSize });
    const differs =
      wanted !== null &&
      size.status === "known" &&
      !size.soldByWeight &&
      (size.total.unit !== wanted.unit || Math.abs(size.total.amount - wanted.amount) > 1e-9);
    // A price by weight is already per kilogram, whatever the name says.
    const unitPrice: UnitPrice | null = product.soldByWeight
      ? { price: product.price, per: "kg" }
      : pricePerBaseUnit(product.price, size);
    return {
      key: optionKey(product),
      product,
      size,
      unitPrice,
      timesBought: timesBought(product, bought),
      otherSize: differs && size.status === "known" ? sizeLabel(size.total) : null,
    };
  });

  // Popular: what the user bought first, then each store's own order. One per brand.
  const inStoreOrder = interleave(
    STORE_IDS.map((store: StoreId) => options.filter((o) => o.product.store === store)),
  );
  const popular = firstOfEach(
    [...inStoreOrder].sort((a, b) => b.timesBought - a.timesBought),
    ({ product }) => [
      product.brand ? `brand:${fold(product.brand)}` : null,
      product.barcode ? `code:${product.barcode}` : null,
    ],
  ).slice(0, TOP);

  // Cheapest: by price per base unit, comparing only like with like. The same
  // product in both stores appears once, at its lower price.
  const unit = wanted?.unit ?? mostCommonUnit(options);
  const per = unit ? ({ g: "kg", ml: "l", unit: "unit", m: "m" } as const)[unit] : null;
  const cheapest = firstOfEach(
    options
      .filter((o) => o.unitPrice !== null && o.unitPrice.per === per)
      .sort((a, b) => a.unitPrice!.price - b.unitPrice!.price),
    ({ product }) => [product.barcode],
  ).slice(0, TOP);

  return { popular, cheapest, per };
}

/** Other things to try when the options are not what the user meant. */
export function suggestions(query: string, options: Options | null): string[] {
  const head = words(query).find((w) => w.length >= 3 && !/\d/.test(w));
  const withoutSize = fold(query)
    .replace(/\b(x\s*)?\d+([.,]\d+)?\s*(kg|kilos?|grs?|g|lts?|litros?|l|ml|cc|u|un|unidades)?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const brands = (options?.popular ?? []).flatMap(({ product }) =>
    head && product.brand ? [`${head} ${product.brand}`] : [],
  );
  const seen = new Set([fold(query)]);
  return [withoutSize, ...brands]
    .filter((text) => {
      const key = fold(text);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}
