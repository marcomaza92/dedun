import { describe, expect, it, vi } from "vitest";
import { runPricing, summarize } from "@/lib/pricing/run";
import { createMemoryStorage } from "@/lib/pricing/storage";
import type { PriceBatch, PricingProgress } from "@/lib/pricing/types";
import { fail, fakeBatch, items, ok } from "./helpers";

describe("runPricing", () => {
  it("prices 200 items in 10 batches of 20 and reports progress after each", async () => {
    const storage = createMemoryStorage();
    const batch = fakeBatch();
    const seen: PricingProgress[] = [];

    const result = await runPricing({
      listId: "l1",
      items: items(200),
      priceBatch: batch.fn,
      storage,
      onProgress: (progress) => seen.push(progress),
    });

    expect(result.status).toBe("complete");
    expect(batch.calls.map((c) => c.length)).toEqual(Array(10).fill(20));
    expect(seen[0]).toMatchObject({ done: 0, total: 200, batch: 0, batches: 10 });
    expect(seen.map((p) => p.done)).toEqual([0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200]);
    expect(storage.snapshot("l1")).toHaveLength(200);
  });

  it("saves each batch before asking for the next", async () => {
    const storage = createMemoryStorage();
    const sizes: number[] = [];
    const priceBatch: PriceBatch = async (batch) => {
      sizes.push(storage.snapshot("l1").length);
      return { ok: true, items: batch.map((i) => ({ id: i.id, stores: { dino: ok("dino"), carrefour: ok("carrefour") } })) };
    };
    await runPricing({ listId: "l1", items: items(45), priceBatch, storage });
    expect(sizes).toEqual([0, 20, 40]);
  });

  it("resumes after a failed batch without asking again for what was saved", async () => {
    const storage = createMemoryStorage();
    let call = 0;
    const flaky: PriceBatch = async (batch) => {
      call++;
      if (call === 4) throw new TypeError("fetch failed");
      return { ok: true, items: batch.map((i) => ({ id: i.id, stores: { dino: ok("dino"), carrefour: ok("carrefour") } })) };
    };

    const first = await runPricing({ listId: "l1", items: items(200), priceBatch: flaky, storage });
    expect(first.status).toBe("paused");
    if (first.status === "paused") expect(first.reason).toEqual({ kind: "network" });
    expect(first.progress).toMatchObject({ done: 60, pending: 140, batch: 3, batches: 10 });

    const retry = fakeBatch();
    const second = await runPricing({ listId: "l1", items: items(200), priceBatch: retry.fn, storage });
    expect(second.status).toBe("complete");
    expect(retry.calls).toHaveLength(7);
    const asked = retry.calls.flat().map((i) => i.id);
    expect(asked).toHaveLength(140);
    expect(asked).not.toContain("item-1");
    expect(asked).not.toContain("item-60");
    expect(asked).toContain("item-61");
  });

  it("resumes in a new session because results come from storage", async () => {
    const storage = createMemoryStorage();
    await runPricing({ listId: "l1", items: items(30), priceBatch: fakeBatch().fn, storage });
    const again = fakeBatch();
    const result = await runPricing({ listId: "l1", items: items(30), priceBatch: again.fn, storage });
    expect(result.status).toBe("complete");
    expect(again.calls).toHaveLength(0);
  });

  it("asks only the store that failed on the next run and keeps the good answer", async () => {
    const storage = createMemoryStorage();
    const first = fakeBatch(() => ({ carrefour: fail("blocked") }));
    const result = await runPricing({ listId: "l1", items: items(3), priceBatch: first.fn, storage });
    expect(result.status).toBe("incomplete");
    expect(result.progress).toMatchObject({ done: 0, failed: 3, pending: 0 });

    const second = fakeBatch();
    const done = await runPricing({ listId: "l1", items: items(3), priceBatch: second.fn, storage });
    expect(done.status).toBe("complete");
    expect(second.calls[0].every((i) => i.stores?.length === 1 && i.stores[0] === "carrefour")).toBe(true);
    const saved = storage.snapshot("l1")[0];
    expect(saved.stores.dino?.status).toBe("ok");
    expect(saved.stores.carrefour?.status).toBe("ok");
  });

  it("does not treat an empty result as a failure, and does not retry it", async () => {
    const storage = createMemoryStorage();
    const empty = { status: "ok" as const, products: [], ranking: "store-default" as const, fetchedAt: "t" };
    const batch = fakeBatch(() => ({ dino: empty, carrefour: empty }));
    expect((await runPricing({ listId: "l", items: items(2), priceBatch: batch.fn, storage })).status).toBe("complete");
    const again = fakeBatch();
    await runPricing({ listId: "l", items: items(2), priceBatch: again.fn, storage });
    expect(again.calls).toHaveLength(0);
  });

  it("stops with a limit pause after saving the batch that hit the limit", async () => {
    const storage = createMemoryStorage();
    const batch = fakeBatch((item, call) =>
      call === 2 && item.id === "item-30"
        ? { dino: fail("limit", 90_000), carrefour: fail("limit", 90_000) }
        : undefined,
    );
    const result = await runPricing({ listId: "l1", items: items(100), priceBatch: batch.fn, storage });
    expect(result.status).toBe("paused");
    if (result.status === "paused") expect(result.reason).toEqual({ kind: "limit", retryAfterMs: 90_000 });
    expect(batch.calls).toHaveLength(2);
    expect(result.progress).toMatchObject({ done: 39, failed: 1, pending: 60 });
    expect(storage.snapshot("l1")).toHaveLength(40);
  });

  it("pauses when the session is gone, and when the server refuses the request", async () => {
    const storage = createMemoryStorage();
    const out: PriceBatch = async () => ({ ok: false, reason: "unauthenticated" });
    const r1 = await runPricing({ listId: "l", items: items(5), priceBatch: out, storage });
    expect(r1).toMatchObject({ status: "paused", reason: { kind: "unauthenticated" } });
    const bad: PriceBatch = async () => ({ ok: false, reason: "invalid" });
    const r2 = await runPricing({ listId: "l", items: items(5), priceBatch: bad, storage });
    expect(r2).toMatchObject({ status: "paused", reason: { kind: "rejected" } });
  });

  it("pauses as aborted when the signal fires", async () => {
    const storage = createMemoryStorage();
    const controller = new AbortController();
    const batch = fakeBatch();
    const result = await runPricing({
      listId: "l",
      items: items(60),
      priceBatch: batch.fn,
      storage,
      signal: controller.signal,
      onProgress: (p) => {
        if (p.batch === 1) controller.abort();
      },
    });
    expect(result).toMatchObject({ status: "paused", reason: { kind: "aborted" } });
    expect(batch.calls).toHaveLength(1);
  });

  it("re-prices an item whose text changed, and skips empty names", async () => {
    const storage = createMemoryStorage();
    await runPricing({ listId: "l", items: items(2), priceBatch: fakeBatch().fn, storage });
    const edited = [{ id: "item-1", name: "otra cosa" }, { id: "item-2", name: "  producto   2 " }, { id: "item-3", name: "  " }];
    const batch = fakeBatch();
    const result = await runPricing({ listId: "l", items: edited, priceBatch: batch.fn, storage });
    expect(batch.calls.flat().map((i) => i.id)).toEqual(["item-1"]);
    expect(result.progress.total).toBe(2);
  });

  it("leaves an item pending when the server leaves it out of the answer", async () => {
    const storage = createMemoryStorage();
    const partial: PriceBatch = async (batch) => ({
      ok: true,
      items: batch.slice(1).map((i) => ({ id: i.id, stores: { dino: ok("dino"), carrefour: ok("carrefour") } })),
    });
    const result = await runPricing({ listId: "l", items: items(3), priceBatch: partial, storage });
    expect(result.status).toBe("incomplete");
    expect(result.progress).toMatchObject({ done: 2, pending: 1 });
  });

  it("keeps going, and says so, when results cannot be saved", async () => {
    const storage = createMemoryStorage();
    storage.save = vi.fn().mockRejectedValue(new Error("quota"));
    const result = await runPricing({ listId: "l", items: items(25), priceBatch: fakeBatch().fn, storage });
    expect(result.status).toBe("complete");
    expect(result.saved).toBe(false);
  });

  it("works from scratch when saved results cannot be read", async () => {
    const storage = createMemoryStorage();
    storage.load = vi.fn().mockRejectedValue(new Error("no indexeddb"));
    const result = await runPricing({ listId: "l", items: items(3), priceBatch: fakeBatch().fn, storage });
    expect(result.status).toBe("complete");
    expect(result.saved).toBe(false);
  });

  it("prices a repeated id once", async () => {
    const batch = fakeBatch();
    const dup = [{ id: "a", name: "leche" }, { id: "a", name: "leche" }];
    const result = await runPricing({ listId: "l", items: dup, priceBatch: batch.fn, storage: createMemoryStorage() });
    expect(batch.calls.flat()).toHaveLength(1);
    expect(result.progress.total).toBe(1);
  });
});

describe("summarize", () => {
  it("counts pending, failed and done", () => {
    const results = new Map([
      ["a", { itemId: "a", query: "producto 1", stores: { dino: ok("dino"), carrefour: ok("carrefour") } }],
      ["b", { itemId: "b", query: "producto 2", stores: { dino: ok("dino"), carrefour: fail() } }],
    ]);
    const list = [
      { id: "a", name: "producto 1" },
      { id: "b", name: "producto 2" },
      { id: "c", name: "producto 3" },
    ];
    expect(summarize(list, results)).toMatchObject({ done: 1, failed: 1, pending: 1, total: 3 });
  });
});
