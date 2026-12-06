import { describe, expect, it } from "vitest";
import { StoreError } from "@/lib/stores/errors";
import { createMemoryQuota } from "@/lib/stores/limits";
import { createStoreService } from "@/lib/stores/service";
import {
  CORDOBA_CAPITAL,
  type StoreAdapter,
  type StoreId,
  type StoreProduct,
  type StoreSearchResult,
} from "@/lib/stores/types";

function product(store: StoreId, barcode: string | null = null): StoreProduct {
  return {
    store,
    storeProductId: `${store}-1`,
    barcode,
    name: "Yerba",
    brand: null,
    category: null,
    categories: [],
    price: 100,
    listPrice: null,
    soldByWeight: false,
    structuredSize: null,
    inStock: true,
    url: "https://example.test",
    imageUrl: null,
  };
}

function result(store: StoreId, products: StoreProduct[]): StoreSearchResult {
  return { store, region: CORDOBA_CAPITAL, ranking: "store-default", products, fetchedAt: "now" };
}

/** An adapter that records how it was called and how many calls overlapped. */
function fakeAdapter(
  id: StoreId,
  options: { barcodesPerRequest?: number; fail?: unknown; delayMs?: number } = {},
) {
  const log = { searches: [] as string[], lookups: [] as string[][], active: 0, peak: 0 };
  const track = async <T>(task: () => T): Promise<T> => {
    log.active++;
    log.peak = Math.max(log.peak, log.active);
    try {
      await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 0));
      if (options.fail) throw options.fail;
      return task();
    } finally {
      log.active--;
    }
  };
  const adapter: StoreAdapter = {
    id,
    region: CORDOBA_CAPITAL,
    supportsPopularSort: false,
    barcodesPerRequest: options.barcodesPerRequest ?? 1,
    search: (query) =>
      track(() => {
        log.searches.push(query);
        return result(id, [product(id)]);
      }),
    lookupBarcodes: (barcodes) =>
      track(() => {
        log.lookups.push([...barcodes]);
        return result(id, barcodes.map((code) => product(id, code)));
      }),
    checkRegion: async () => ({ store: id, ok: true, region: CORDOBA_CAPITAL, checks: [] }),
  };
  return { adapter, log };
}

function setup(
  options: { limit?: number; concurrency?: number; failDino?: unknown; clock?: () => number } = {},
) {
  const dino = fakeAdapter("dino", { fail: options.failDino, delayMs: 2 });
  const carrefour = fakeAdapter("carrefour", { barcodesPerRequest: 5, delayMs: 2 });
  const clock = options.clock ?? (() => 0);
  const service = createStoreService({
    adapters: [dino.adapter, carrefour.adapter],
    quota: createMemoryQuota(clock),
    userLimit: options.limit ?? 600,
    concurrencyPerStore: options.concurrency,
    now: clock,
  });
  return { service, dino, carrefour };
}

describe("store service: search", () => {
  it("searches both stores and reports each outcome", async () => {
    const { service, dino, carrefour } = setup();
    const outcomes = await service.search("user-1", "yerba");

    expect(outcomes.map((o) => [o.store, o.status])).toEqual([
      ["dino", "ok"],
      ["carrefour", "ok"],
    ]);
    expect(dino.log.searches).toEqual(["yerba"]);
    expect(carrefour.log.searches).toEqual(["yerba"]);
  });

  it("can search one store", async () => {
    const { service, dino, carrefour } = setup();
    const outcomes = await service.search("user-1", "yerba", { stores: ["carrefour"] });
    expect(outcomes.map((o) => o.store)).toEqual(["carrefour"]);
    expect(dino.log.searches).toHaveLength(0);
    expect(carrefour.log.searches).toHaveLength(1);
  });

  it("keeps the other store's prices when one store fails", async () => {
    const { service } = setup({ failDino: new StoreError("blocked", "dino", "refused") });
    const [dino, carrefour] = await service.search("user-1", "yerba");

    expect(dino).toMatchObject({ store: "dino", status: "error", error: { kind: "blocked" } });
    expect(carrefour).toMatchObject({ store: "carrefour", status: "ok" });
  });

  it("wraps an unexpected error as unavailable and keeps the cause", async () => {
    const cause = new TypeError("boom");
    const { service } = setup({ failDino: cause });
    const [dino] = await service.search("user-1", "yerba");
    expect(dino).toMatchObject({ status: "error", error: { kind: "unavailable" } });
    expect(dino.status === "error" && dino.error.cause).toBe(cause);
  });
});

describe("store service: per-user limit", () => {
  it("stops a user at the limit and says when to retry", async () => {
    let clock = 5 * 60 * 1000;
    const { service, dino } = setup({ limit: 2, clock: () => clock });

    await service.search("user-1", "a");
    await service.search("user-1", "b");
    const refused = await service.search("user-1", "c").catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(StoreError);
    expect(refused).toMatchObject({ kind: "limit", retryAfterMs: 55 * 60 * 1000 });
    expect(dino.log.searches).toEqual(["a", "b"]);

    clock = 60 * 60 * 1000;
    await expect(service.search("user-1", "d")).resolves.toHaveLength(2);
  });

  it("does not let one user use up another's searches", async () => {
    const { service } = setup({ limit: 1 });
    await service.search("user-1", "a");
    await expect(service.search("user-1", "b")).rejects.toMatchObject({ kind: "limit" });
    await expect(service.search("user-2", "a")).resolves.toHaveLength(2);
  });

  it("counts one search once, however many stores it reaches", async () => {
    const { service } = setup({ limit: 2 });
    await service.search("user-1", "a");
    await expect(service.search("user-1", "b")).resolves.toHaveLength(2);
  });

  it("does not charge for a request it rejects", async () => {
    const { service } = setup({ limit: 1 });
    await expect(service.search("user-1", "   ")).rejects.toMatchObject({ kind: "invalid-input" });
    await expect(service.search("user-1", "a", { stores: [] })).rejects.toMatchObject({
      kind: "invalid-input",
    });
    await expect(service.search("user-1", "a")).resolves.toHaveLength(2);
  });

  it("does not search without a user", async () => {
    const { service, dino } = setup();
    await expect(service.search(" ", "yerba")).rejects.toMatchObject({ kind: "invalid-input" });
    expect(dino.log.searches).toHaveLength(0);
  });
});

describe("store service: barcode lookup", () => {
  const codes = Array.from({ length: 12 }, (_, i) => String(7790000000000 + i));

  it("splits the list by what each store accepts per request", async () => {
    const { service, dino, carrefour } = setup();
    const outcomes = await service.lookupBarcodes("user-1", codes);

    expect(dino.log.lookups).toHaveLength(12);
    expect(carrefour.log.lookups.map((chunk) => chunk.length)).toEqual([5, 5, 2]);
    for (const outcome of outcomes) {
      expect(outcome.status === "ok" && outcome.result.products).toHaveLength(12);
    }
  });

  it("charges one unit per barcode", async () => {
    const { service } = setup({ limit: 14 });
    await service.lookupBarcodes("user-1", codes);
    await expect(service.search("user-1", "a")).resolves.toHaveLength(2);
    await expect(service.search("user-1", "b")).resolves.toHaveLength(2);
    await expect(service.search("user-1", "c")).rejects.toMatchObject({ kind: "limit" });
  });

  it("charges nothing for a repeated barcode", async () => {
    const { service, dino } = setup({ limit: 2 });
    await service.lookupBarcodes("user-1", ["7790000000001", "7790000000001", "7790000000002"]);
    expect(dino.log.lookups).toHaveLength(2);
  });

  it("keeps in-flight requests per store under the cap, across a whole list", async () => {
    const { service, dino, carrefour } = setup({ concurrency: 3 });
    await service.lookupBarcodes("user-1", codes);
    expect(dino.log.peak).toBeLessThanOrEqual(3);
    expect(dino.log.peak).toBeGreaterThan(1);
    expect(carrefour.log.peak).toBeLessThanOrEqual(3);
  });

  it("shares the cap between users", async () => {
    const { service, dino } = setup({ concurrency: 2 });
    await Promise.all([
      service.lookupBarcodes("user-1", codes.slice(0, 6), { stores: ["dino"] }),
      service.lookupBarcodes("user-2", codes.slice(6), { stores: ["dino"] }),
    ]);
    expect(dino.log.peak).toBeLessThanOrEqual(2);
  });

  it("rejects anything that is not a barcode before charging or searching", async () => {
    const { service, dino } = setup({ limit: 1 });
    await expect(service.lookupBarcodes("user-1", ["abc"])).rejects.toMatchObject({
      kind: "invalid-input",
    });
    await expect(service.lookupBarcodes("user-1", [])).rejects.toMatchObject({
      kind: "invalid-input",
    });
    expect(dino.log.lookups).toHaveLength(0);
    await expect(service.search("user-1", "a")).resolves.toHaveLength(2);
  });
});
