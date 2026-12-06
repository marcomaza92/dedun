import { describe, expect, it, vi } from "vitest";
import {
  Semaphore,
  createFallbackQuota,
  createMemoryQuota,
  createSupabaseQuota,
  type QuotaStore,
} from "@/lib/stores/limits";
import { fakeFetch, json } from "./helpers";

const HOUR = 60 * 60 * 1000;
const USER = "00000000-0000-0000-0000-0000000000a1";

describe("memory quota", () => {
  it("allows up to the limit and then refuses", async () => {
    const quota = createMemoryQuota(() => 0);
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await quota.take("u", 1, 3, HOUR));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
  });

  it("counts each user on their own", async () => {
    const quota = createMemoryQuota(() => 0);
    await quota.take("a", 2, 2, HOUR);
    expect((await quota.take("a", 1, 2, HOUR)).allowed).toBe(false);
    expect((await quota.take("b", 1, 2, HOUR)).allowed).toBe(true);
  });

  it("starts a fresh budget when the window ends", async () => {
    let clock = 10 * 60 * 1000;
    const quota = createMemoryQuota(() => clock);
    await quota.take("u", 1, 1, HOUR);
    const denied = await quota.take("u", 1, 1, HOUR);
    expect(denied).toMatchObject({ allowed: false, resetAt: HOUR });

    clock = HOUR;
    expect((await quota.take("u", 1, 1, HOUR)).allowed).toBe(true);
  });

  it("spends nothing on a refusal", async () => {
    const quota = createMemoryQuota(() => 0);
    await quota.take("u", 3, 5, HOUR);
    expect((await quota.take("u", 4, 5, HOUR)).allowed).toBe(false);
    // Two units are still left.
    expect(await quota.take("u", 2, 5, HOUR)).toMatchObject({ allowed: true, remaining: 0 });
  });

  it("refuses a request bigger than the whole limit", async () => {
    const quota = createMemoryQuota(() => 0);
    expect((await quota.take("u", 11, 10, HOUR)).allowed).toBe(false);
  });
});

describe("supabase quota", () => {
  const ok = [{ allowed: true, remaining: 41, reset_at: "2026-12-06T16:00:00+00:00" }];

  it("calls the take_store_searches function with the service role", async () => {
    const stub = fakeFetch(() => json(ok));
    const quota = createSupabaseQuota({
      url: "https://project.supabase.co/",
      serviceRoleKey: "service-key",
      fetch: stub.fetch,
    });

    const result = await quota.take(USER, 3, 600, HOUR);

    expect(result).toEqual({
      allowed: true,
      remaining: 41,
      resetAt: Date.parse("2026-12-06T16:00:00Z"),
    });
    expect(stub.calls[0]).toMatchObject({
      method: "POST",
      url: "https://project.supabase.co/rest/v1/rpc/take_store_searches",
      headers: { apikey: "service-key", authorization: "Bearer service-key" },
    });
    expect(JSON.parse(stub.calls[0].body ?? "{}")).toEqual({
      p_user_id: USER,
      p_cost: 3,
      p_limit: 600,
      p_window_seconds: 3600,
    });
  });

  it("passes a refusal on", async () => {
    const stub = fakeFetch(() =>
      json([{ allowed: false, remaining: 0, reset_at: "2026-12-06T16:00:00Z" }]),
    );
    const quota = createSupabaseQuota({ url: "https://x.supabase.co", serviceRoleKey: "k", fetch: stub.fetch });
    expect((await quota.take(USER, 1, 600, HOUR)).allowed).toBe(false);
  });

  it("throws, instead of allowing, when the service fails or answers oddly", async () => {
    const failing = createSupabaseQuota({
      url: "https://x.supabase.co",
      serviceRoleKey: "k",
      fetch: fakeFetch(() => json({ message: "function not found" }, 404)).fetch,
    });
    await expect(failing.take(USER, 1, 600, HOUR)).rejects.toThrow("404");

    const odd = createSupabaseQuota({
      url: "https://x.supabase.co",
      serviceRoleKey: "k",
      fetch: fakeFetch(() => json([{ nope: true }])).fetch,
    });
    await expect(odd.take(USER, 1, 600, HOUR)).rejects.toThrow("unknown shape");
  });

  it("only accepts a user id (uuid) as the key", async () => {
    const stub = fakeFetch(() => json(ok));
    const quota = createSupabaseQuota({ url: "https://x.supabase.co", serviceRoleKey: "k", fetch: stub.fetch });
    await expect(quota.take("not-a-uuid", 1, 600, HOUR)).rejects.toThrow("uuid");
    expect(stub.calls).toHaveLength(0);
  });
});

describe("fallback quota", () => {
  const allow: QuotaStore = { take: async () => ({ allowed: true, remaining: 9, resetAt: 1 }) };
  const broken: QuotaStore = {
    take: async () => {
      throw new Error("table is missing");
    },
  };

  it("uses the shared quota while it works", async () => {
    const onError = vi.fn();
    const quota = createFallbackQuota(allow, createMemoryQuota(() => 0), onError);
    expect(await quota.take("u", 1, 10, HOUR)).toMatchObject({ remaining: 9 });
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps limiting per instance when the shared quota is down", async () => {
    const onError = vi.fn();
    const quota = createFallbackQuota(broken, createMemoryQuota(() => 0), onError);
    expect((await quota.take("u", 1, 1, HOUR)).allowed).toBe(true);
    expect((await quota.take("u", 1, 1, HOUR)).allowed).toBe(false);
    expect(onError).toHaveBeenCalledTimes(2);
  });
});

describe("semaphore", () => {
  it("never runs more than its size at once, and runs everything", async () => {
    const gate = new Semaphore(2);
    let active = 0;
    let peak = 0;
    let done = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        gate.run(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
          done++;
        }),
      ),
    );
    expect(peak).toBe(2);
    expect(done).toBe(8);
  });

  it("hands a freed slot straight to the next waiter, so a latecomer cannot jump in", async () => {
    const gate = new Semaphore(1);
    let active = 0;
    let peak = 0;
    const work = async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
    };
    let latecomer: Promise<void> | undefined;

    const first = gate.run(async () => {
      await work();
      // Runs after the first task is done but before its slot is released:
      // the latecomer arrives in the middle of the hand-over.
      queueMicrotask(() => queueMicrotask(() => (latecomer = gate.run(work))));
    });
    const waiter = gate.run(work);

    await Promise.all([first, waiter]);
    await latecomer;
    expect(peak).toBe(1);
  });

  it("frees the slot when a task fails", async () => {
    const gate = new Semaphore(1);
    await expect(gate.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(gate.run(async () => "next")).resolves.toBe("next");
  });

  it("starts waiting tasks in the order they arrived", async () => {
    const gate = new Semaphore(1);
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3].map((n) =>
        gate.run(async () => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          order.push(n);
        }),
      ),
    );
    expect(order).toEqual([1, 2, 3]);
  });
});
