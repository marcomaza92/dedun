import { describe, expect, it, vi } from "vitest";
import { CANDIDATES_PER_STORE, parseBatchRequest, priceBatch } from "@/lib/pricing/batch";
import { StoreError, type StoreOutcome, type StoreService } from "@/lib/stores";
import { product } from "./helpers";

const region = { postalCode: "5000", label: "Córdoba Capital" };
const okOutcome = (store: "dino" | "carrefour"): StoreOutcome => ({
  store,
  status: "ok",
  result: { store, region, ranking: "store-default", products: [product(store, "1")], fetchedAt: "t" },
});

function service(search: StoreService["search"]): StoreService & { search: ReturnType<typeof vi.fn> } {
  return { search: vi.fn(search), lookupBarcodes: vi.fn() } as never;
}

describe("parseBatchRequest", () => {
  it("accepts up to 20 items and cleans the names", () => {
    expect(parseBatchRequest([{ id: "a", name: "  yerba   mate " }])).toEqual([
      { id: "a", name: "yerba mate", stores: undefined },
    ]);
    const twenty = Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, name: "x" }));
    expect(parseBatchRequest(twenty)).toHaveLength(20);
  });

  it.each([
    ["not an array", "leche"],
    ["empty", []],
    ["21 items", Array.from({ length: 21 }, (_, i) => ({ id: `i${i}`, name: "x" }))],
    ["blank name", [{ id: "a", name: "   " }]],
    ["name too long", [{ id: "a", name: "x".repeat(201) }]],
    ["no id", [{ name: "leche" }]],
    ["repeated id", [{ id: "a", name: "x" }, { id: "a", name: "y" }]],
    ["unknown store", [{ id: "a", name: "x", stores: ["coto"] }]],
    ["empty stores", [{ id: "a", name: "x", stores: [] }]],
    ["null item", [null]],
  ])("refuses %s", (_label, input) => {
    expect(parseBatchRequest(input)).toBeNull();
  });
});

describe("priceBatch", () => {
  it("searches each item with the session's user id and returns candidates per store", async () => {
    const svc = service(async () => [okOutcome("dino"), okOutcome("carrefour")]);
    const response = await priceBatch(svc, "user-1", [{ id: "a", name: "leche" }, { id: "b", name: "pan" }]);

    expect(response.ok).toBe(true);
    expect(svc.search).toHaveBeenCalledTimes(2);
    expect(svc.search).toHaveBeenCalledWith("user-1", "leche", expect.objectContaining({ limit: CANDIDATES_PER_STORE }));
    if (response.ok) {
      expect(response.items.map((i) => i.id)).toEqual(["a", "b"]);
      expect(response.items[0].stores.dino).toMatchObject({ status: "ok" });
    }
  });

  it("asks only the stores requested", async () => {
    const svc = service(async () => [okOutcome("carrefour")]);
    const response = await priceBatch(svc, "u", [{ id: "a", name: "leche", stores: ["carrefour"] }]);
    expect(svc.search).toHaveBeenCalledWith("u", "leche", expect.objectContaining({ stores: ["carrefour"] }));
    expect(response.ok && Object.keys(response.items[0].stores)).toEqual(["carrefour"]);
  });

  it("keeps one store's error beside the other store's prices", async () => {
    const svc = service(async () => [
      okOutcome("dino"),
      { store: "carrefour", status: "error", error: new StoreError("blocked", "carrefour", "no") },
    ]);
    const response = await priceBatch(svc, "u", [{ id: "a", name: "leche" }]);
    expect(response.ok && response.items[0].stores).toMatchObject({
      dino: { status: "ok" },
      carrefour: { status: "error", kind: "blocked" },
    });
  });

  it("turns a reached limit into an error for each store, with the wait", async () => {
    const svc = service(async () => {
      throw new StoreError("limit", null, "limit", { retryAfterMs: 60_000 });
    });
    const response = await priceBatch(svc, "u", [{ id: "a", name: "leche" }]);
    expect(response.ok && response.items[0].stores).toEqual({
      dino: { status: "error", kind: "limit", retryAfterMs: 60_000 },
      carrefour: { status: "error", kind: "limit", retryAfterMs: 60_000 },
    });
  });

  it("turns an unexpected throw into 'unavailable' and does not fail the other items", async () => {
    let n = 0;
    const svc = service(async () => {
      if (n++ === 0) throw new Error("boom");
      return [okOutcome("dino"), okOutcome("carrefour")];
    });
    const response = await priceBatch(svc, "u", [{ id: "a", name: "x" }, { id: "b", name: "y" }]);
    expect(response.ok && response.items[0].stores.dino).toEqual({ status: "error", kind: "unavailable" });
    expect(response.ok && response.items[1].stores.dino).toMatchObject({ status: "ok" });
  });

  it("marks a store missing from the service answer as unavailable, not as 'no results'", async () => {
    const svc = service(async () => [okOutcome("dino")]);
    const response = await priceBatch(svc, "u", [{ id: "a", name: "x" }]);
    expect(response.ok && response.items[0].stores.carrefour).toEqual({ status: "error", kind: "unavailable" });
  });

  it("refuses an invalid request without searching", async () => {
    const svc = service(async () => []);
    expect(await priceBatch(svc, "u", "leche")).toEqual({ ok: false, reason: "invalid" });
    expect(svc.search).not.toHaveBeenCalled();
  });
});
