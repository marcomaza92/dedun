import { StoreError } from "./errors";
import { Semaphore, type QuotaStore } from "./limits";
import { isBarcode } from "./parse";
import {
  STORE_IDS,
  type SearchOptions,
  type StoreAdapter,
  type StoreId,
  type StoreProduct,
  type StoreSearchResult,
} from "./types";

/** One 200-item list is about 400 lookups (PTS section 1), so this leaves room to retry. */
export const DEFAULT_USER_LIMIT = 600;
export const DEFAULT_WINDOW_MS = 60 * 60 * 1000;
/** PTS section 3: four at a time priced 24 searches in 3.2 s. */
export const DEFAULT_STORE_CONCURRENCY = 4;

export type StoreOutcome =
  | { store: StoreId; status: "ok"; result: StoreSearchResult }
  | { store: StoreId; status: "error"; error: StoreError };

export interface StoreServiceOptions {
  adapters: readonly StoreAdapter[];
  quota: QuotaStore;
  userLimit?: number;
  windowMs?: number;
  concurrencyPerStore?: number;
  now?: () => number;
}

export interface MultiSearchOptions extends Pick<SearchOptions, "limit" | "sort" | "signal"> {
  /** Defaults to every store. */
  stores?: readonly StoreId[];
}

export interface StoreService {
  /** Search the typed name in each store. One search is one unit of the user's limit. */
  search(userId: string, query: string, options?: MultiSearchOptions): Promise<StoreOutcome[]>;
  /** Exact barcode lookup. Each barcode is one unit of the user's limit. */
  lookupBarcodes(
    userId: string,
    barcodes: readonly string[],
    options?: Pick<MultiSearchOptions, "stores" | "signal">,
  ): Promise<StoreOutcome[]>;
}

function toStoreError(store: StoreId, error: unknown): StoreError {
  if (error instanceof StoreError) return error;
  return new StoreError("unavailable", store, `${store} failed unexpectedly`, { cause: error });
}

export function createStoreService(options: StoreServiceOptions): StoreService {
  const userLimit = options.userLimit ?? DEFAULT_USER_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options.now ?? Date.now;
  const gates = new Map<StoreId, Semaphore>(
    options.adapters.map((adapter) => [
      adapter.id,
      new Semaphore(options.concurrencyPerStore ?? DEFAULT_STORE_CONCURRENCY),
    ]),
  );

  function pick(stores: readonly StoreId[] | undefined): StoreAdapter[] {
    const wanted = stores ?? STORE_IDS;
    const picked = options.adapters.filter((adapter) => wanted.includes(adapter.id));
    if (picked.length === 0) {
      throw new StoreError("invalid-input", null, "No store matches the request");
    }
    return picked;
  }

  async function spend(userId: string, cost: number): Promise<void> {
    if (userId.trim() === "") {
      throw new StoreError("invalid-input", null, "A user id is required to search");
    }
    const quota = await options.quota.take(userId, cost, userLimit, windowMs);
    if (!quota.allowed) {
      throw new StoreError("limit", null, "The search limit was reached; try again later", {
        retryAfterMs: Math.max(quota.resetAt - now(), 0),
      });
    }
  }

  async function perStore(
    adapters: readonly StoreAdapter[],
    run: (adapter: StoreAdapter) => Promise<StoreSearchResult>,
  ): Promise<StoreOutcome[]> {
    // One store failing must not hide the other store's prices.
    return Promise.all(
      adapters.map(async (adapter): Promise<StoreOutcome> => {
        try {
          return { store: adapter.id, status: "ok", result: await run(adapter) };
        } catch (error) {
          return { store: adapter.id, status: "error", error: toStoreError(adapter.id, error) };
        }
      }),
    );
  }

  const gated = <T>(adapter: StoreAdapter, task: () => Promise<T>) =>
    (gates.get(adapter.id) as Semaphore).run(task);

  return {
    async search(userId, query, searchOptions = {}) {
      if (query.trim() === "") {
        throw new StoreError("invalid-input", null, "The search text is empty");
      }
      const adapters = pick(searchOptions.stores);
      await spend(userId, 1);
      return perStore(adapters, (adapter) =>
        gated(adapter, () =>
          adapter.search(query, {
            limit: searchOptions.limit,
            sort: searchOptions.sort,
            signal: searchOptions.signal,
          }),
        ),
      );
    },

    async lookupBarcodes(userId, barcodes, lookupOptions = {}) {
      const wanted = [...new Set(barcodes)];
      if (wanted.length === 0 || wanted.some((code) => !isBarcode(code))) {
        throw new StoreError("invalid-input", null, "Barcodes must be 8 to 14 digits");
      }
      const adapters = pick(lookupOptions.stores);
      await spend(userId, wanted.length);
      return perStore(adapters, async (adapter) => {
        const chunks: string[][] = [];
        for (let at = 0; at < wanted.length; at += adapter.barcodesPerRequest) {
          chunks.push(wanted.slice(at, at + adapter.barcodesPerRequest));
        }
        // Chunks run side by side, but the store's gate keeps the total in flight low.
        const results = await Promise.all(
          chunks.map((chunk) =>
            gated(adapter, () => adapter.lookupBarcodes(chunk, { signal: lookupOptions.signal })),
          ),
        );
        const products: StoreProduct[] = results.flatMap((r) => r.products);
        return { ...results[0], products };
      });
    },
  };
}
