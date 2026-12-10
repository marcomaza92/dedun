import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordActivity } from "@/lib/activity/record";

function database(insert: (rows: unknown) => Promise<{ error: { message: string } | null }>) {
  return { from: () => ({ insert }) } as unknown as SupabaseClient;
}

afterEach(() => vi.restoreAllMocks());

describe("recordActivity", () => {
  it("notes each product once and skips lines without one", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    await recordActivity(database(insert), "purchased", ["a", null, "a", "b"], "2026-12-10");
    expect(insert).toHaveBeenCalledWith([
      { product_id: "a", kind: "purchased", occurred_at: "2026-12-10" },
      { product_id: "b", kind: "purchased", occurred_at: "2026-12-10" },
    ]);
  });

  it("writes nothing when there is no product", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    await recordActivity(database(insert), "added", [null]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("never fails the action it is noting", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const refused = database(async () => ({ error: { message: "no" } }));
    const offline = database(async () => Promise.reject(new Error("offline")));
    await expect(recordActivity(refused, "selected", ["a"])).resolves.toBeUndefined();
    await expect(recordActivity(offline, "selected", ["a"])).resolves.toBeUndefined();
  });
});
