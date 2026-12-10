import { aliasName } from "@/lib/pricing/query";
import { MAX_ITEM_NAME_LENGTH } from "@/lib/pricing/types";
import { isBarcode, isRecord, round2 } from "@/lib/stores/parse";
import { DEFAULT_SEARCH_LIMIT, type StoreProduct } from "@/lib/stores/types";

// What `pnpm sync:prices` and the app say to each other. Both sides import this,
// so the command never sends something the app would refuse.

export const QUEUE_PATH = "/api/sync/queue";
export const RESULTS_PATH = "/api/sync/results";

/** Most lookups one run is given: about eight minutes at one per second. */
export const QUEUE_LIMIT = 500;
/** Most lookups one results request may carry. */
export const MAX_BATCH = 20;
export const MAX_PRODUCTS_PER_LOOKUP = DEFAULT_SEARCH_LIMIT;

export interface SyncQueue {
  /** Product names typed in lists, lower case with single spaces. */
  names: string[];
  barcodes: string[];
}

export type LookupKind = "name" | "barcode";

export interface Lookup {
  kind: LookupKind;
  term: string;
}

/** What Dino answered for one lookup. No products means it sells nothing like it. */
export interface LookupResult extends Lookup {
  products: StoreProduct[];
}

/** `numeric(12, 2)` in the database. */
const MAX_PRICE = 9_999_999_999;
const DINO_URL_PREFIX = "https://www.dinoonline.com.ar/";

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

const isOptionalText = (value: unknown, max: number): value is string | null =>
  value === null || (typeof value === "string" && value.length <= max);

/** Rounded to cents; `null` when it is not a price the database accepts. */
function price(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value > MAX_PRICE) return null;
  const rounded = round2(value);
  return rounded > 0 ? rounded : null;
}

function structuredSize(value: unknown): StoreProduct["structuredSize"] | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const { contenidoTotal, rangocapacidad } = value;
  if (!isOptionalText(rangocapacidad, 100)) return undefined;
  if (typeof contenidoTotal !== "number" && !isOptionalText(contenidoTotal, 50)) return undefined;
  return { contenidoTotal, rangocapacidad };
}

/** A copy with only the known fields, or `null` when it is not a Dino product. */
export function parseProduct(input: unknown): StoreProduct | null {
  if (!isRecord(input) || input.store !== "dino") return null;
  const { storeProductId, barcode, name, brand, category, categories, soldByWeight, inStock, url } =
    input;
  const now = price(input.price);
  const before = input.listPrice === null ? null : price(input.listPrice);
  const size = structuredSize(input.structuredSize);

  if (typeof storeProductId !== "string" || !/^[\w-]{1,64}$/.test(storeProductId)) return null;
  if (barcode !== null && (typeof barcode !== "string" || !isBarcode(barcode))) return null;
  if (!isText(name, 300) || !isOptionalText(brand, 200) || !isOptionalText(category, 200)) {
    return null;
  }
  if (!Array.isArray(categories) || categories.length > 50) return null;
  if (!categories.every((c): c is string => isText(c, 200))) return null;
  if (now === null || (input.listPrice !== null && before === null) || size === undefined) {
    return null;
  }
  if (typeof soldByWeight !== "boolean") return null;
  if (inStock !== null && typeof inStock !== "boolean") return null;
  // Shown as a link in the app, so it can only point at Dino.
  if (!isText(url, 500) || !url.startsWith(DINO_URL_PREFIX)) return null;

  const image = input.imageUrl;
  return {
    store: "dino",
    storeProductId,
    barcode,
    name,
    brand,
    category,
    categories,
    price: now,
    listPrice: before,
    soldByWeight,
    structuredSize: size,
    inStock,
    url,
    // A picture is not worth losing a price over.
    imageUrl: isText(image, 1000) && image.startsWith("https://") ? image : null,
  };
}

function parseResult(input: unknown): LookupResult | null {
  if (!isRecord(input)) return null;
  const { kind, term, products } = input;
  if (kind !== "name" && kind !== "barcode") return null;
  if (typeof term !== "string") return null;
  const wanted = kind === "name" ? aliasName(term) : term;
  if (kind === "barcode" && !isBarcode(wanted)) return null;
  if (wanted === "" || wanted.length > MAX_ITEM_NAME_LENGTH) return null;
  if (!Array.isArray(products) || products.length > MAX_PRODUCTS_PER_LOOKUP) return null;

  const parsed: StoreProduct[] = [];
  for (const raw of products) {
    const product = parseProduct(raw);
    if (!product || (kind === "barcode" && product.barcode !== wanted)) return null;
    parsed.push(product);
  }
  return { kind, term: wanted, products: parsed };
}

/** The body of a results request. `null` refuses all of it: nothing is half saved. */
export function parseResults(input: unknown): LookupResult[] | null {
  if (!isRecord(input) || !Array.isArray(input.results)) return null;
  if (input.results.length === 0 || input.results.length > MAX_BATCH) return null;
  const results: LookupResult[] = [];
  const seen = new Set<string>();
  for (const raw of input.results) {
    const result = parseResult(raw);
    if (!result) return null;
    const key = `${result.kind}:${result.term}`;
    if (seen.has(key)) return null;
    seen.add(key);
    results.push(result);
  }
  return results;
}

/** The queue as the command receives it. `null` when the app answered something else. */
export function parseQueue(input: unknown): SyncQueue | null {
  if (!isRecord(input) || !Array.isArray(input.names) || !Array.isArray(input.barcodes)) {
    return null;
  }
  const names = input.names.filter((n): n is string => isText(n, MAX_ITEM_NAME_LENGTH));
  const barcodes = input.barcodes.filter(
    (b): b is string => typeof b === "string" && isBarcode(b),
  );
  return { names, barcodes };
}
