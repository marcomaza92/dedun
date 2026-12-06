import type { StoreProduct } from "@/lib/stores/types";
import { normalizeQuery } from "@/lib/pricing/query";
import type {
  BatchItemResult,
  BatchRequestItem,
  BatchResponse,
  PriceBatch,
  PricingItem,
  StoreResult,
} from "@/lib/pricing/types";

export function product(store: "dino" | "carrefour", id: string): StoreProduct {
  return {
    store,
    storeProductId: id,
    barcode: null,
    name: `Producto ${id}`,
    brand: null,
    category: null,
    categories: [],
    price: 100,
    listPrice: null,
    soldByWeight: false,
    structuredSize: null,
    inStock: true,
    url: `https://example.test/${id}`,
    imageUrl: null,
  };
}

export const ok = (store: "dino" | "carrefour", id = "1"): StoreResult => ({
  status: "ok",
  products: [product(store, id)],
  ranking: "store-default",
  fetchedAt: "2026-12-06T12:00:00.000Z",
});

export const fail = (kind: "unavailable" | "limit" | "blocked" = "unavailable", retryAfterMs?: number): StoreResult => ({
  status: "error",
  kind,
  ...(retryAfterMs !== undefined && { retryAfterMs }),
});

export function items(count: number, prefix = "item"): PricingItem[] {
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}-${i + 1}`, name: `producto ${i + 1}` }));
}

/** A priceBatch that answers every asked store with a good result unless `answer` says otherwise. */
export function fakeBatch(
  answer?: (item: BatchRequestItem, call: number) => Partial<BatchItemResult["stores"]> | undefined,
) {
  const calls: BatchRequestItem[][] = [];
  const fn: PriceBatch = async (batch): Promise<BatchResponse> => {
    calls.push(batch);
    return {
      ok: true,
      items: batch.map((item) => {
        const custom = answer?.(item, calls.length);
        const stores: BatchItemResult["stores"] = {};
        for (const store of item.stores ?? (["dino", "carrefour"] as const)) {
          stores[store] = custom?.[store] ?? ok(store, normalizeQuery(item.name));
        }
        return { id: item.id, stores };
      }),
    };
  };
  return { fn, calls };
}
