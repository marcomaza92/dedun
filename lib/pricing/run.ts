import { STORE_IDS } from "@/lib/stores/types";
import { isNotSynced, normalizeQuery, storesToAsk } from "./query";
import {
  BATCH_SIZE,
  type BatchItemResult,
  type ItemPricing,
  type PauseReason,
  type PriceBatch,
  type PricingItem,
  type PricingProgress,
  type PricingRunResult,
  type PricingStorage,
} from "./types";

export interface RunPricingOptions {
  listId: string;
  items: readonly PricingItem[];
  priceBatch: PriceBatch;
  storage: PricingStorage;
  batchSize?: number;
  signal?: AbortSignal;
  /** Called with the first state and after every batch. */
  onProgress?: (progress: PricingProgress, results: ReadonlyMap<string, ItemPricing>) => void;
}

/** Counts for the items as they stand. Items with no name are not counted. */
export function summarize(
  items: readonly PricingItem[],
  results: ReadonlyMap<string, ItemPricing>,
  batch = { done: 0, total: 0 },
): PricingProgress {
  const progress: PricingProgress = {
    done: 0,
    failed: 0,
    pending: 0,
    total: 0,
    batch: batch.done,
    batches: batch.total,
  };
  const counted = new Set<string>();
  for (const item of items) {
    const query = normalizeQuery(item.name);
    if (query === "" || counted.has(item.id)) continue;
    counted.add(item.id);
    progress.total++;
    const saved = results.get(item.id);
    const stores = saved && saved.query === query ? saved.stores : {};
    const answered = STORE_IDS.filter((store) => stores[store] !== undefined).length;
    if (answered === 0) progress.pending++;
    else if (STORE_IDS.every((s) => stores[s]?.status === "ok" || isNotSynced(stores[s]))) {
      progress.done++;
      if (STORE_IDS.some((s) => isNotSynced(stores[s]))) {
        progress.unsynced = (progress.unsynced ?? 0) + 1;
      }
    } else progress.failed++;
    for (const store of STORE_IDS) {
      const result = stores[store];
      if (result?.status !== "ok" || !result.saved || result.products.length === 0) continue;
      if (!progress.savedAt || result.fetchedAt < progress.savedAt) {
        progress.savedAt = result.fetchedAt;
      }
    }
  }
  return progress;
}

function mergeResult(
  previous: ItemPricing | undefined,
  query: string,
  result: BatchItemResult,
  asked: readonly string[],
): ItemPricing {
  // Keep a store's good answer from an earlier run; replace only what was asked again.
  const kept = previous && previous.query === query ? previous.stores : {};
  const stores = { ...kept };
  for (const store of STORE_IDS) {
    const answer = result.stores[store];
    if (!answer || !asked.includes(store)) continue;
    // Checking for a newer saved price must not lose the one we have.
    if (answer.status === "error" && stores[store]?.status === "ok") continue;
    stores[store] = answer;
  }
  return { itemId: result.id, query, stores };
}

function limitReason(results: readonly BatchItemResult[]): PauseReason | undefined {
  let retryAfterMs: number | undefined;
  let hit = false;
  for (const result of results) {
    for (const store of STORE_IDS) {
      const answer = result.stores[store];
      if (answer?.status === "error" && answer.kind === "limit") {
        hit = true;
        if (answer.retryAfterMs !== undefined) {
          retryAfterMs = Math.max(retryAfterMs ?? 0, answer.retryAfterMs);
        }
      }
    }
  }
  return hit ? { kind: "limit", retryAfterMs } : undefined;
}

/**
 * Prices a list in batches of 20, saving each batch as it arrives.
 *
 * Resuming is the same call again: items that already have an answer from
 * every store are skipped, and an item with one failed store only asks that
 * store. A batch that cannot be reached, a sign-in that expired, or a reached
 * search limit stops the run with what was saved so far. Nothing here throws
 * for those; the caller decides how to show them.
 */
export async function runPricing(options: RunPricingOptions): Promise<PricingRunResult> {
  const { listId, items, priceBatch, storage, signal, onProgress } = options;
  const batchSize = options.batchSize ?? BATCH_SIZE;

  let saved = true;
  let results: Map<string, ItemPricing>;
  try {
    results = await storage.load(listId);
  } catch {
    // Without saved results this is a fresh run; saving may still work.
    results = new Map();
    saved = false;
  }

  // One entry per item id: a repeated id would price (and count) it twice.
  const seen = new Set<string>();
  const work: Array<{ id: string; name: string; query: string; stores: ReturnType<typeof storesToAsk> }> = [];
  for (const item of items) {
    const query = normalizeQuery(item.name);
    if (query === "" || seen.has(item.id)) continue;
    seen.add(item.id);
    const stores = storesToAsk(query, results.get(item.id));
    if (stores.length > 0) work.push({ id: item.id, name: query, query, stores });
  }

  const batches = Math.ceil(work.length / batchSize);
  let finished = 0;
  const report = () =>
    onProgress?.(summarize(items, results, { done: finished, total: batches }), results);
  const outcome = (
    reason: PauseReason | undefined,
  ): PricingRunResult => {
    const progress = summarize(items, results, { done: finished, total: batches });
    if (reason) return { status: "paused", reason, progress, saved };
    const complete = progress.failed === 0 && progress.pending === 0;
    return { status: complete ? "complete" : "incomplete", progress, saved };
  };

  report();

  for (let at = 0; at < work.length; at += batchSize) {
    if (signal?.aborted) return outcome({ kind: "aborted" });
    const batch = work.slice(at, at + batchSize);

    let response;
    try {
      response = await priceBatch(
        batch.map(({ id, name, stores }) => ({ id, name, stores })),
        signal,
      );
    } catch {
      return outcome(signal?.aborted ? { kind: "aborted" } : { kind: "network" });
    }
    if (!response.ok) {
      return outcome({ kind: response.reason === "unauthenticated" ? "unauthenticated" : "rejected" });
    }

    const byId = new Map(response.items.map((result) => [result.id, result]));
    const fresh: ItemPricing[] = [];
    for (const entry of batch) {
      const result = byId.get(entry.id);
      if (!result) continue; // The server left it out: it stays pending and a resume asks again.
      const merged = mergeResult(results.get(entry.id), entry.query, result, entry.stores);
      results.set(entry.id, merged);
      fresh.push(merged);
    }

    try {
      await storage.save(listId, fresh);
    } catch {
      // Results stay in memory for this run; tell the caller they will not survive a reload.
      saved = false;
    }
    finished++;
    report();

    const limit = limitReason(response.items);
    if (limit) return outcome(limit);
  }

  return outcome(undefined);
}
