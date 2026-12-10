import { describe, expect, it } from "vitest";
import { StoreError, type StoreErrorKind } from "@/lib/stores/errors";
import { CORDOBA_CAPITAL, type StoreProduct, type StoreSearchResult } from "@/lib/stores/types";
import { appOrigin, createSyncApi } from "@/lib/sync/client";
import type { LookupResult, SyncQueue } from "@/lib/sync/protocol";
import {
  formatSummary,
  MIN_INTERVAL_MS,
  runSync,
  SEND_EVERY,
  type SyncApi,
} from "@/lib/sync/run";
import { dinoProduct } from "./helpers";

const names = (n: number) => Array.from({ length: n }, (_, i) => `producto ${i}`);

function fakeApi(queue: Partial<SyncQueue>, sendError?: Error) {
  const sent: LookupResult[][] = [];
  const api: SyncApi = {
    async queue() {
      return { names: [], barcodes: [], ...queue };
    },
    async send(results) {
      if (sendError) throw sendError;
      sent.push(results);
    },
  };
  return { api, sent };
}

/** Answers each request in turn; `"found"` once the script runs out. */
function fakeDino(script: Array<"found" | "none" | StoreErrorKind> = []) {
  const asked: string[] = [];
  const startedAt: number[] = [];
  let clock = 0;
  const answer = async (term: string): Promise<StoreSearchResult> => {
    asked.push(term);
    startedAt.push(clock);
    const next = script.shift() ?? "found";
    if (next !== "found" && next !== "none") throw new StoreError(next, "dino", `dino ${next}`);
    const products: StoreProduct[] = next === "found" ? [dinoProduct()] : [];
    return {
      store: "dino",
      region: CORDOBA_CAPITAL,
      ranking: "store-default",
      products,
      fetchedAt: new Date(0).toISOString(),
    };
  };
  return {
    asked,
    startedAt,
    dino: {
      search: (query: string) => answer(query),
      lookupBarcodes: (codes: readonly string[]) => answer(codes[0]),
    },
    now: () => clock,
    wait: async (ms: number) => {
      clock += ms;
    },
  };
}

describe("runSync", () => {
  it("looks up names and barcodes and counts what happened", async () => {
    const { api, sent } = fakeApi({ names: ["yerba", "nada"], barcodes: ["7790000000001"] });
    const store = fakeDino(["found", "none", "unavailable"]);

    const summary = await runSync({ api, ...store });

    expect(store.asked).toEqual(["yerba", "nada", "7790000000001"]);
    expect(summary).toEqual({ queued: 3, lookedUp: 3, saved: 1, notFound: 1, failed: 1 });
    // A failed lookup is not sent, so it stays in the queue.
    expect(sent.flat().map((r) => [r.kind, r.term, r.products.length])).toEqual([
      ["name", "yerba", 1],
      ["name", "nada", 0],
    ]);
  });

  it("starts requests at least a second apart", async () => {
    const store = fakeDino(["found", "blocked", "found", "unavailable"]);
    await runSync({ api: fakeApi({ names: names(4) }).api, ...store });
    expect(store.startedAt).toEqual([0, 1, 2, 3].map((i) => i * MIN_INTERVAL_MS));
  });

  it("sends in batches as it goes", async () => {
    const { api, sent } = fakeApi({ names: names(SEND_EVERY * 2 + 3) });
    await runSync({ api, ...fakeDino() });
    expect(sent.map((batch) => batch.length)).toEqual([SEND_EVERY, SEND_EVERY, 3]);
  });

  it("stops after 3 refusals in a row, saves what it had and says so", async () => {
    const { api, sent } = fakeApi({ names: names(10) });
    const store = fakeDino(["found", "blocked", "blocked", "blocked"]);

    const summary = await runSync({ api, ...store });

    expect(store.asked).toHaveLength(4);
    expect(summary).toMatchObject({ lookedUp: 4, saved: 1, failed: 3, stopped: { reason: "refused" } });
    expect(sent.flat()).toHaveLength(1);
    expect(formatSummary(summary)).toContain("Dino refused 3 requests in a row");
  });

  it.each(["found", "none", "unavailable"] as const)(
    "starts counting refusals again after %s",
    async (between) => {
      const store = fakeDino(["blocked", "blocked", between, "blocked", "blocked"]);
      const summary = await runSync({ api: fakeApi({ names: names(6) }).api, ...store });
      expect(store.asked).toHaveLength(6);
      expect(summary.stopped).toBeUndefined();
    },
  );

  it("stops asking Dino when the app cannot save", async () => {
    const { api } = fakeApi({ names: names(SEND_EVERY * 3) }, new Error("The app answered 500."));
    const store = fakeDino();

    const summary = await runSync({ api, ...store });

    expect(store.asked).toHaveLength(SEND_EVERY);
    expect(summary).toMatchObject({ saved: 0, failed: SEND_EVERY, stopped: { reason: "app" } });
    expect(formatSummary(summary)).toContain("The app answered 500.");
  });

  it("does nothing with an empty queue", async () => {
    const store = fakeDino();
    const summary = await runSync({ api: fakeApi({}).api, ...store });
    expect(store.asked).toEqual([]);
    expect(formatSummary(summary)).toContain("Nothing to look up");
  });
});

describe("createSyncApi", () => {
  const api = (response: Response) =>
    createSyncApi({ url: "https://app.example/", token: "secret", fetch: async () => response });

  it("sends the token and reads the queue", async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const client = createSyncApi({
      url: "https://app.example/",
      token: "secret",
      fetch: async (url, init) => {
        seen = { url: String(url), init };
        return Response.json({ names: ["yerba"], barcodes: [] });
      },
    });
    expect(await client.queue()).toEqual({ names: ["yerba"], barcodes: [] });
    expect(seen?.url).toBe("https://app.example/api/sync/queue");
    expect(seen?.init?.headers).toMatchObject({ authorization: "Bearer secret" });
  });

  it.each([
    [401, "Check SYNC_TOKEN"],
    [307, "Check DEDUN_URL"],
    [500, "answered 500"],
  ])("explains a %s", async (status, message) => {
    await expect(api(new Response(null, { status })).queue()).rejects.toThrow(message);
  });

  it("only sends the token over HTTPS or to this computer", () => {
    expect(appOrigin("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(() => appOrigin("http://app.example")).toThrow("https://");
    expect(() => appOrigin("app.example")).toThrow("not an address");
  });
});
