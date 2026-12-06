import { describe, expect, it } from "vitest";
import {
  MAX_CONSECUTIVE_FAILURES,
  runPriceSnapshots,
  type DueProduct,
  type SnapshotRepository,
  type SnapshotRow,
} from "@/lib/snapshots/run";
import { StoreError } from "@/lib/stores/errors";
import {
  CORDOBA_CAPITAL,
  type StoreAdapter,
  type StoreId,
  type StoreProduct,
} from "@/lib/stores/types";

function product(store: StoreId, storeProductId: string, over: Partial<StoreProduct> = {}): StoreProduct {
  return {
    store,
    storeProductId,
    barcode: null,
    name: "Yerba",
    brand: null,
    category: null,
    categories: [],
    price: 1234.5,
    listPrice: null,
    soldByWeight: false,
    structuredSize: null,
    inStock: true,
    url: "https://example.test",
    imageUrl: null,
    ...over,
  };
}

const due = (n: number, store = "carrefour"): DueProduct[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${store}-row-${i}`,
    storeProductId: `${store}-sku-${i}`,
    barcode: String(7790000000000 + i),
  }));

function fakeAdapter(
  id: StoreId,
  barcodesPerRequest: number,
  lookup: (barcodes: readonly string[]) => StoreProduct[] | Error,
): StoreAdapter & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    id,
    region: CORDOBA_CAPITAL,
    supportsPopularSort: false,
    barcodesPerRequest,
    calls,
    async search() {
      throw new Error("not used");
    },
    async lookupBarcodes(barcodes) {
      calls.push([...barcodes]);
      const out = lookup(barcodes);
      if (out instanceof Error) throw out;
      return { store: id, region: CORDOBA_CAPITAL, ranking: "store-default", products: out, fetchedAt: "2026-12-07T06:00:00.000Z" };
    },
    async checkRegion() {
      throw new Error("not used");
    },
  };
}

function memoryRepo(queue: Partial<Record<StoreId, DueProduct[]>>) {
  const saved: SnapshotRow[] = [];
  const checked: string[] = [];
  const repo: SnapshotRepository = {
    async listDue(store) {
      return queue[store] ?? [];
    },
    async saveSnapshots(rows) {
      saved.push(...rows);
    },
    async markChecked(ids) {
      checked.push(...ids);
    },
  };
  return { repo, saved, checked };
}

describe("runPriceSnapshots", () => {
  it("saves a dated price per product and marks it checked", async () => {
    const items = due(7);
    const adapter = fakeAdapter("carrefour", 5, (codes) =>
      codes.map((code) => product("carrefour", items[Number(code) - 7790000000000].storeProductId, { price: 100.456, listPrice: 150 })),
    );
    const { repo, saved, checked } = memoryRepo({ carrefour: items });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(adapter.calls.map((c) => c.length)).toEqual([5, 2]);
    expect(summary).toMatchObject({ status: "complete", due: 7, saved: 7, missing: 0, pending: 0 });
    expect(saved).toHaveLength(7);
    expect(saved[0]).toEqual({
      storeProductId: "carrefour-row-0",
      price: 100.46,
      listPrice: 150,
      soldByWeight: false,
      inStock: true,
      regionPostalCode: "5000",
      fetchedAt: "2026-12-07T06:00:00.000Z",
    });
    expect(checked).toHaveLength(7);
  });

  it("marks a product the store no longer sells as checked, without a snapshot", async () => {
    const items = due(2);
    const adapter = fakeAdapter("carrefour", 5, () => [product("carrefour", items[0].storeProductId)]);
    const { repo, saved, checked } = memoryRepo({ carrefour: items });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(summary).toMatchObject({ status: "complete", saved: 1, missing: 1, pending: 0 });
    expect(saved.map((r) => r.storeProductId)).toEqual(["carrefour-row-0"]);
    expect(checked).toEqual(["carrefour-row-0", "carrefour-row-1"]);
  });

  it("matches by the store's own id, not by barcode alone", async () => {
    const items = due(1);
    const adapter = fakeAdapter("carrefour", 5, () => [product("carrefour", "some-other-sku")]);
    const { repo, saved } = memoryRepo({ carrefour: items });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(saved).toEqual([]);
    expect(summary.missing).toBe(1);
  });

  it("does not save a zero or invalid price", async () => {
    const items = due(2, "dino");
    const adapter = fakeAdapter("dino", 1, (codes) => [
      product("dino", items[Number(codes[0]) - 7790000000000].storeProductId, { price: codes[0].endsWith("0") ? 0 : Number.NaN }),
    ]);
    const { repo, saved } = memoryRepo({ dino: items });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(saved).toEqual([]);
    expect(summary.missing).toBe(2);
  });

  it("keeps the per-kilogram flag and drops a nonsense list price", async () => {
    const items = due(1);
    const adapter = fakeAdapter("carrefour", 5, () => [
      product("carrefour", items[0].storeProductId, { soldByWeight: true, listPrice: 0, inStock: null }),
    ]);
    const { repo, saved } = memoryRepo({ carrefour: items });

    await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(saved[0]).toMatchObject({ soldByWeight: true, listPrice: null, inStock: null });
  });

  it("leaves a failed batch unmarked and carries on with the others", async () => {
    const items = due(3, "dino");
    let first = true;
    const adapter = fakeAdapter("dino", 1, (codes) => {
      if (first) {
        first = false;
        return new StoreError("unavailable", "dino", "timeout");
      }
      return [product("dino", items[Number(codes[0]) - 7790000000000].storeProductId)];
    });
    const { repo, saved, checked } = memoryRepo({ dino: items });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo, concurrency: 1 });

    expect(saved).toHaveLength(2);
    expect(checked).toEqual(["dino-row-1", "dino-row-2"]);
    expect(summary).toMatchObject({ status: "partial", saved: 2, pending: 1 });
  });

  it("gives up on a store that keeps failing, and still finishes the other store", async () => {
    const dinoItems = due(20, "dino");
    const carrefourItems = due(2, "carrefour");
    const dino = fakeAdapter("dino", 1, () => new StoreError("unavailable", "dino", "down"));
    const carrefour = fakeAdapter("carrefour", 5, (codes) =>
      codes.map((code) => product("carrefour", carrefourItems[Number(code) - 7790000000000].storeProductId)),
    );
    const { repo, saved, checked } = memoryRepo({ dino: dinoItems, carrefour: carrefourItems });

    const summaries = await runPriceSnapshots({ adapters: [dino, carrefour], repository: repo, concurrency: 1 });

    expect(dino.calls).toHaveLength(MAX_CONSECUTIVE_FAILURES);
    expect(summaries[0]).toMatchObject({ store: "dino", status: "failed", reason: "store-failing", pending: 20 });
    expect(summaries[1]).toMatchObject({ store: "carrefour", status: "complete", saved: 2 });
    expect(saved).toHaveLength(2);
    expect(checked.every((id) => id.startsWith("carrefour"))).toBe(true);
  });

  it.each(["blocked", "region"] as const)("stops a store at once on a %s error", async (kind) => {
    const adapter = fakeAdapter("carrefour", 1, () => new StoreError(kind, "carrefour", "no"));
    const { repo } = memoryRepo({ carrefour: due(10) });

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo, concurrency: 1 });

    expect(adapter.calls).toHaveLength(1);
    expect(summary).toMatchObject({ status: "failed", reason: "store-blocked", pending: 10 });
  });

  it("stops asking the store when saving fails", async () => {
    const adapter = fakeAdapter("carrefour", 1, (codes) => [product("carrefour", `carrefour-sku-${Number(codes[0]) - 7790000000000}`)]);
    const { repo } = memoryRepo({ carrefour: due(10) });
    repo.saveSnapshots = async () => {
      throw new Error("database down");
    };

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo, concurrency: 1 });

    expect(adapter.calls).toHaveLength(1);
    expect(summary).toMatchObject({ status: "failed", reason: "error", error: "database down" });
  });

  it("stops at the time budget and leaves the rest for the next run", async () => {
    const items = due(10, "dino");
    let clock = 0;
    const adapter = fakeAdapter("dino", 1, (codes) => {
      clock += 100;
      return [product("dino", items[Number(codes[0]) - 7790000000000].storeProductId)];
    });
    const { repo } = memoryRepo({ dino: items });

    const [summary] = await runPriceSnapshots({
      adapters: [adapter],
      repository: repo,
      concurrency: 1,
      budgetMs: 350,
      now: () => clock,
    });

    expect(summary).toMatchObject({ status: "partial", reason: "out-of-time", saved: 4, pending: 6 });
  });

  it("reports a store whose queue cannot be read, without touching the store", async () => {
    const adapter = fakeAdapter("carrefour", 5, () => []);
    const { repo } = memoryRepo({});
    repo.listDue = async () => {
      throw new Error("function missing");
    };

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(adapter.calls).toEqual([]);
    expect(summary).toMatchObject({ status: "failed", reason: "error", error: "function missing" });
  });

  it("does nothing when nothing is due", async () => {
    const adapter = fakeAdapter("carrefour", 5, () => []);
    const { repo } = memoryRepo({});

    const [summary] = await runPriceSnapshots({ adapters: [adapter], repository: repo });

    expect(summary).toMatchObject({ status: "complete", due: 0 });
    expect(adapter.calls).toEqual([]);
  });
});
