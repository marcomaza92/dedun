import { describe, expect, it, vi } from "vitest";
import { StoreError, type StoreErrorKind } from "@/lib/stores/errors";
import { createMemoryQuota } from "@/lib/stores/limits";
import { withSavedPrices, type SavedBarcode, type SavedLookups } from "@/lib/stores/saved";
import { createStoreService } from "@/lib/stores/service";
import { CORDOBA_CAPITAL, type StoreAdapter, type StoreId } from "@/lib/stores/types";
import { product } from "../pricing/helpers";

const SEEN = "2026-12-08T12:00:00.000Z";

function adapter(id: StoreId, fail?: StoreErrorKind): StoreAdapter {
  const answer = async () => {
    if (fail) throw new StoreError(fail, id, "refused");
    return {
      store: id,
      region: CORDOBA_CAPITAL,
      ranking: "store-default" as const,
      products: [product(id, "live")],
      fetchedAt: "2026-12-10T12:00:00.000Z",
    };
  };
  return {
    id,
    region: CORDOBA_CAPITAL,
    supportsPopularSort: false,
    barcodesPerRequest: 5,
    search: answer,
    lookupBarcodes: answer,
    checkRegion: async () => ({ store: id, ok: true, region: CORDOBA_CAPITAL, checks: [] }),
  };
}

function setup({
  dino,
  carrefour,
  names = {},
  barcodes = [],
}: {
  dino?: StoreErrorKind;
  carrefour?: StoreErrorKind;
  names?: Record<string, string[]>;
  barcodes?: [string, SavedBarcode][];
}) {
  const lookups: SavedLookups = {
    byName: vi.fn(async (term: string) =>
      names[term]
        ? { products: names[term].map((id) => product("dino", id)), fetchedAt: SEEN }
        : null,
    ),
    byBarcodes: vi.fn(async (wanted: readonly string[]) => {
      return new Map(barcodes.filter(([code]) => wanted.includes(code)));
    }),
  };
  const service = withSavedPrices(
    createStoreService({
      adapters: [adapter("dino", dino), adapter("carrefour", carrefour)],
      quota: createMemoryQuota(),
    }),
    lookups,
  );
  return { service, lookups };
}

describe("search with saved Dino prices", () => {
  it("answers from what was synced when Dino refuses, found by the normalised name", async () => {
    const { service } = setup({ dino: "blocked", names: { "yerba mate": ["a", "b"] } });
    const [dino, carrefour] = await service.search("user", "  Yerba   MATE ");
    expect(dino).toMatchObject({
      status: "ok",
      result: { saved: true, fetchedAt: SEEN, products: [{ storeProductId: "a" }, {}] },
    });
    expect(carrefour).toMatchObject({ status: "ok", result: { products: [{ storeProductId: "live" }] } });
  });

  it("says a name is not synced yet, which is not a failure", async () => {
    const { service } = setup({ dino: "blocked" });
    const [dino] = await service.search("user", "yerba");
    expect(dino).toMatchObject({ status: "error", error: { kind: "not-synced" } });
  });

  it("keeps the failure when Dino is only down and nothing is saved", async () => {
    const { service } = setup({ dino: "unavailable" });
    const [dino] = await service.search("user", "yerba");
    expect(dino).toMatchObject({ status: "error", error: { kind: "unavailable" } });
  });

  it("uses the saved answer when Dino is down", async () => {
    const { service } = setup({ dino: "unavailable", names: { yerba: ["a"] } });
    const [dino] = await service.search("user", "yerba");
    expect(dino).toMatchObject({ status: "ok", result: { saved: true } });
  });

  it("does not read saved prices while Dino answers", async () => {
    const { service, lookups } = setup({ names: { yerba: ["a"] } });
    const [dino] = await service.search("user", "yerba");
    expect(dino).toMatchObject({ status: "ok", result: { products: [{ storeProductId: "live" }] } });
    expect(lookups.byName).not.toHaveBeenCalled();
  });

  it("never answers for Carrefour from saved prices", async () => {
    const { service, lookups } = setup({ carrefour: "blocked", names: { yerba: ["a"] } });
    const [, carrefour] = await service.search("user", "yerba");
    expect(carrefour).toMatchObject({ status: "error", error: { kind: "blocked" } });
    expect(lookups.byName).not.toHaveBeenCalled();
  });

  it("keeps Dino's failure when the saved prices cannot be read", async () => {
    const { service, lookups } = setup({ dino: "blocked" });
    vi.mocked(lookups.byName).mockRejectedValue(new Error("database down"));
    const [dino] = await service.search("user", "yerba");
    expect(dino).toMatchObject({ status: "error", error: { kind: "blocked" } });
  });
});

describe("barcode lookup with saved Dino prices", () => {
  it("returns what it knows, when each was seen, and which codes it knows nothing about", async () => {
    const { service } = setup({
      dino: "blocked",
      barcodes: [
        ["11111111", { product: product("dino", "a"), fetchedAt: SEEN }],
        // Dino said it does not sell this one.
        ["22222222", { product: null, fetchedAt: "2026-12-01T12:00:00.000Z" }],
      ],
    });
    const [dino] = await service.lookupBarcodes("user", ["11111111", "22222222", "33333333"]);
    expect(dino).toMatchObject({
      status: "ok",
      result: {
        saved: true,
        products: [{ storeProductId: "a" }],
        seenAt: { a: SEEN },
        unsyncedBarcodes: ["33333333"],
      },
    });
  });

  it("says nothing is synced when it knows none of them", async () => {
    const { service } = setup({ dino: "blocked" });
    const [dino] = await service.lookupBarcodes("user", ["33333333"]);
    expect(dino).toMatchObject({ status: "error", error: { kind: "not-synced" } });
  });
});
