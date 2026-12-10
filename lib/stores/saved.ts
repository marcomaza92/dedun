import { aliasName } from "@/lib/pricing/query";
import { StoreError, type StoreErrorKind } from "./errors";
import type { StoreOutcome, StoreService } from "./service";
import {
  CORDOBA_CAPITAL,
  DEFAULT_SEARCH_LIMIT,
  type StoreProduct,
  type StoreSearchResult,
} from "./types";

// Dino refuses the servers the app runs on (DED-57), so when it cannot be asked
// the app answers with what `pnpm sync:prices` saved (DEV-17). Carrefour is
// always asked live.

/** What Dino answered to one typed name. No products means it sells nothing like it. */
export interface SavedSearch {
  products: StoreProduct[];
  fetchedAt: string;
}

/** The latest thing Dino said about a barcode. `null`: it does not sell it. */
export interface SavedBarcode {
  product: StoreProduct | null;
  fetchedAt: string;
}

export interface SavedLookups {
  /** `term` is the typed name, lower case with single spaces. `null`: never synced. */
  byName(term: string): Promise<SavedSearch | null>;
  /** Barcodes never synced are left out. */
  byBarcodes(barcodes: readonly string[]): Promise<Map<string, SavedBarcode>>;
}

/** Failures that mean the store could not be asked. */
const CANNOT_ASK: ReadonlySet<StoreErrorKind> = new Set([
  "blocked",
  "unavailable",
  "bad-response",
  "region",
]);

function savedResult(
  products: StoreProduct[],
  fetchedAt: string,
  extra: Pick<StoreSearchResult, "seenAt" | "unsyncedBarcodes"> = {},
): StoreSearchResult {
  return {
    store: "dino",
    region: CORDOBA_CAPITAL,
    ranking: "store-default",
    products,
    fetchedAt,
    saved: true,
    ...extra,
  };
}

/** The same service, answering for Dino from saved lookups when Dino fails. */
export function withSavedPrices(
  service: StoreService,
  lookups: SavedLookups,
  onError: (error: unknown) => void = () => {},
): StoreService {
  async function fallBack(
    outcomes: StoreOutcome[],
    read: () => Promise<StoreSearchResult | null>,
  ): Promise<StoreOutcome[]> {
    return Promise.all(
      outcomes.map(async (outcome): Promise<StoreOutcome> => {
        if (outcome.store !== "dino" || outcome.status === "ok") return outcome;
        if (!CANNOT_ASK.has(outcome.error.kind)) return outcome;
        let result: StoreSearchResult | null;
        try {
          result = await read();
        } catch (error) {
          onError(error);
          return outcome;
        }
        if (result) return { store: "dino", status: "ok", result };
        // Only a refusal is expected to last. Anything else may work on a retry.
        if (outcome.error.kind !== "blocked") return outcome;
        return {
          store: "dino",
          status: "error",
          error: new StoreError("not-synced", "dino", "No saved Dino price for this yet", {
            cause: outcome.error,
          }),
        };
      }),
    );
  }

  return {
    async search(userId, query, options) {
      const outcomes = await service.search(userId, query, options);
      return fallBack(outcomes, async () => {
        const saved = await lookups.byName(aliasName(query));
        if (!saved) return null;
        const limit = options?.limit ?? DEFAULT_SEARCH_LIMIT;
        return savedResult(saved.products.slice(0, limit), saved.fetchedAt);
      });
    },

    async lookupBarcodes(userId, barcodes, options) {
      const outcomes = await service.lookupBarcodes(userId, barcodes, options);
      return fallBack(outcomes, async () => {
        const wanted = [...new Set(barcodes)];
        const saved = await lookups.byBarcodes(wanted);
        if (saved.size === 0) return null;
        const known = [...saved.values()];
        const sold = known.flatMap(({ product, fetchedAt }) =>
          product ? [{ product, fetchedAt }] : [],
        );
        const oldest = known.map((entry) => entry.fetchedAt).sort()[0];
        return savedResult(
          sold.map((entry) => entry.product),
          oldest,
          {
            seenAt: Object.fromEntries(sold.map((e) => [e.product.storeProductId, e.fetchedAt])),
            unsyncedBarcodes: wanted.filter((code) => !saved.has(code)),
          },
        );
      });
    },
  };
}
