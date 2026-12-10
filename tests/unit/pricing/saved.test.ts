import { describe, expect, it } from "vitest";
import { storesToAsk } from "@/lib/pricing/query";
import { runPricing, summarize } from "@/lib/pricing/run";
import { createMemoryStorage } from "@/lib/pricing/storage";
import type { ItemPricing, StoreResult } from "@/lib/pricing/types";
import { fakeBatch, ok } from "./helpers";

const notSynced: StoreResult = { status: "error", kind: "not-synced" };
const saved = (fetchedAt: string): StoreResult => ({
  ...(ok("dino") as Extract<StoreResult, { status: "ok" }>),
  fetchedAt,
  saved: true,
});

const item = { id: "1", name: "yerba" };
const pricing = (dino: StoreResult): ItemPricing => ({
  itemId: "1",
  query: "yerba",
  stores: { dino, carrefour: ok("carrefour") },
});

describe("summarize with saved Dino prices", () => {
  it("counts a product without a synced price as answered, not as failed", () => {
    const progress = summarize([item], new Map([["1", pricing(notSynced)]]));
    expect(progress).toMatchObject({ done: 1, failed: 0, unsynced: 1 });
  });

  it("reports the oldest saved price in use", () => {
    const results = new Map([
      ["1", pricing(saved("2026-12-08T00:00:00.000Z"))],
      ["2", { ...pricing(saved("2026-12-01T00:00:00.000Z")), itemId: "2" }],
    ]);
    const progress = summarize([item, { id: "2", name: "yerba" }], results);
    expect(progress.savedAt).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("asking again", () => {
  it("asks Dino again while nothing is synced", () => {
    expect(storesToAsk("yerba", pricing(notSynced))).toEqual(["dino"]);
  });

  it("looks for a newer saved price after a day", () => {
    expect(storesToAsk("yerba", pricing(saved(new Date().toISOString())))).toEqual([]);
    expect(storesToAsk("yerba", pricing(saved("2026-01-01T00:00:00.000Z")))).toEqual(["dino"]);
  });

  it("keeps the saved price when looking for a newer one fails", async () => {
    const storage = createMemoryStorage();
    const old = saved("2026-01-01T00:00:00.000Z");
    await storage.save("list", [pricing(old)]);
    const batch = fakeBatch(() => ({ dino: { status: "error", kind: "unavailable" } }));
    await runPricing({ listId: "list", items: [item], priceBatch: batch.fn, storage });
    expect(storage.snapshot("list")[0].stores.dino).toEqual(old);
  });
});
