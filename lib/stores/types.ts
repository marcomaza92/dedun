import type { StructuredSize } from "@/lib/measures";

// Common shape for store adapters (PTS section 4). Every adapter returns
// these types, so the pricing and matching code never sees a store payload.

export const STORE_IDS = ["dino", "carrefour"] as const;
export type StoreId = (typeof STORE_IDS)[number];

export interface StoreProduct {
  store: StoreId;
  /** The store's own SKU id. Stable across searches. */
  storeProductId: string;
  /** EAN/UPC, digits only. */
  barcode: string | null;
  name: string;
  brand: string | null;
  /** Narrowest category name the store gives. */
  category: string | null;
  /** Every category name the store lists for the product, in no particular order. */
  categories: string[];
  /** Price the customer pays now, in pesos. For `soldByWeight` it is per kilogram. */
  price: number;
  /** Price before an offer, when the store shows one. */
  listPrice: number | null;
  /** True when the price is per kilogram and the customer picks the weight. */
  soldByWeight: boolean;
  /**
   * The store's own size fields, untouched, for `resolveProductSize` in
   * `@/lib/measures` (DEV-06), which reads the name first and uses these only
   * when the name has no size. Dino only; `null` when the store gives none.
   */
  structuredSize: StructuredSize | null;
  /** Whether the store reports stock. `null` when it says nothing. */
  inStock: boolean | null;
  url: string;
  imageUrl: string | null;
}

/** The area prices are for. Both stores are pinned to Córdoba Capital. */
export interface StoreRegion {
  postalCode: string;
  label: string;
}

export type SearchSort = "relevance" | "popular";

/**
 * How the products are ordered. `popular` means the store's best-seller sort
 * was applied; `store-default` means the store's own order (PTS section 7:
 * label it as such).
 */
export type Ranking = "popular" | "store-default";

export interface SearchOptions {
  /** Most products to return. Defaults to 12, capped at 50. */
  limit?: number;
  sort?: SearchSort;
  signal?: AbortSignal;
}

export interface StoreSearchResult {
  store: StoreId;
  region: StoreRegion;
  ranking: Ranking;
  products: StoreProduct[];
  /** ISO timestamp of the request. For saved answers, of the oldest one used. */
  fetchedAt: string;
  /** The store could not be asked: this is what `pnpm sync:prices` saved. */
  saved?: true;
  /** Saved barcode lookups only: when each product was seen, by `storeProductId`. */
  seenAt?: Record<string, string>;
  /** Saved barcode lookups only: barcodes nothing is saved for. Unknown, not "not sold". */
  unsyncedBarcodes?: string[];
}

export interface RegionCheckItem {
  name: string;
  ok: boolean;
  detail: string;
}

export interface RegionCheck {
  store: StoreId;
  ok: boolean;
  region: StoreRegion;
  checks: RegionCheckItem[];
}

export interface StoreAdapter {
  readonly id: StoreId;
  readonly region: StoreRegion;
  /** Whether `sort: "popular"` changes the order for this store. */
  readonly supportsPopularSort: boolean;
  /** Barcodes one request can look up. Callers split longer lists into chunks this size. */
  readonly barcodesPerRequest: number;
  search(query: string, options?: SearchOptions): Promise<StoreSearchResult>;
  /** Exact barcode lookup. Barcodes the store does not sell are left out. */
  lookupBarcodes(
    barcodes: readonly string[],
    options?: Pick<SearchOptions, "signal">,
  ): Promise<StoreSearchResult>;
  /** Confirms prices really are for the region. Never throws for a wrong region. */
  checkRegion(options?: Pick<SearchOptions, "signal">): Promise<RegionCheck>;
}

export const CORDOBA_CAPITAL: StoreRegion = {
  postalCode: "5000",
  label: "Córdoba Capital",
};

export const DEFAULT_SEARCH_LIMIT = 12;
export const MAX_SEARCH_LIMIT = 50;
