import { StoreError } from "@/lib/stores/errors";
import type { StoreAdapter, StoreId, StoreProduct } from "@/lib/stores/types";

// The weekly price snapshot (PTS sections 4, 5 and 10). Looks up every catalog
// product that has a barcode and no recent check, and saves its price with the date.
//
// The cron runs daily and a product is due again after 7 days, so one run that
// ends early (time budget, a store down) is finished by the next one instead of
// losing a week.

export const DUE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** Vercel's function limit is 300 s; leave room to write the last chunk. */
export const DEFAULT_BUDGET_MS = 240_000;
/** Politeness towards the stores: no user is waiting on this job. */
export const DEFAULT_CONCURRENCY = 2;
/** Most products one store gets per run. */
export const DEFAULT_MAX_PER_STORE = 600;
/** A store that fails this many requests in a row is left for the next run. */
export const MAX_CONSECUTIVE_FAILURES = 3;

export interface DueProduct {
  /** `store_products.id` */
  id: string;
  storeProductId: string;
  barcode: string;
}

export interface SnapshotRow {
  storeProductId: string;
  price: number;
  listPrice: number | null;
  soldByWeight: boolean;
  inStock: boolean | null;
  regionPostalCode: string;
  fetchedAt: string;
}

export interface SnapshotRepository {
  listDue(store: StoreId, olderThanMs: number, limit: number): Promise<DueProduct[]>;
  /** Idempotent: a row for the same product, region and day is kept as it was. */
  saveSnapshots(rows: readonly SnapshotRow[]): Promise<void>;
  markChecked(ids: readonly string[], at: string): Promise<void>;
}

export type StoreRunStatus = "complete" | "partial" | "failed";

export interface StoreRunSummary {
  store: StoreId;
  status: StoreRunStatus;
  due: number;
  saved: number;
  /** The store no longer sells it (or answered without a usable price). */
  missing: number;
  /** Left for the next run: out of time, or the store kept failing. */
  pending: number;
  /** Why the run stopped early, if it did. */
  reason?: "out-of-time" | "store-failing" | "store-blocked" | "error";
  error?: string;
}

export interface RunOptions {
  adapters: readonly StoreAdapter[];
  repository: SnapshotRepository;
  budgetMs?: number;
  concurrency?: number;
  maxPerStore?: number;
  now?: () => number;
  signal?: AbortSignal;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
}

const money = (value: number) => Math.round(value * 100) / 100;

function toRow(product: StoreProduct, id: string, region: string, fetchedAt: string): SnapshotRow | null {
  if (!Number.isFinite(product.price) || product.price <= 0) return null;
  const list = product.listPrice;
  return {
    storeProductId: id,
    price: money(product.price),
    listPrice: list !== null && Number.isFinite(list) && list > 0 ? money(list) : null,
    soldByWeight: product.soldByWeight,
    inStock: product.inStock,
    regionPostalCode: region,
    fetchedAt,
  };
}

async function runStore(adapter: StoreAdapter, options: RunOptions, deadline: number): Promise<StoreRunSummary> {
  const now = options.now ?? Date.now;
  const summary: StoreRunSummary = {
    store: adapter.id,
    status: "complete",
    due: 0,
    saved: 0,
    missing: 0,
    pending: 0,
  };

  let due: DueProduct[];
  try {
    due = await options.repository.listDue(
      adapter.id,
      DUE_AFTER_MS,
      options.maxPerStore ?? DEFAULT_MAX_PER_STORE,
    );
  } catch (error) {
    return { ...summary, status: "failed", reason: "error", error: describe(error) };
  }
  summary.due = due.length;

  const queue = chunk(due, adapter.barcodesPerRequest);
  let consecutiveFailures = 0;
  let stop: StoreRunSummary["reason"];
  let processed = 0;

  async function worker() {
    for (;;) {
      if (stop) return;
      if (options.signal?.aborted || now() >= deadline) {
        stop ??= "out-of-time";
        return;
      }
      const batch = queue.shift();
      if (!batch) return;

      try {
        const result = await adapter.lookupBarcodes(
          batch.map((p) => p.barcode),
          { signal: options.signal },
        );
        consecutiveFailures = 0;

        // Match by the store's own id: a barcode can list several SKUs.
        const byId = new Map(result.products.map((p) => [p.storeProductId, p]));
        const rows: SnapshotRow[] = [];
        for (const item of batch) {
          const found = byId.get(item.storeProductId);
          const row = found && toRow(found, item.id, result.region.postalCode, result.fetchedAt);
          if (row) rows.push(row);
        }
        // Snapshots first: if marking fails, the retry only meets rows that already exist.
        if (rows.length > 0) await options.repository.saveSnapshots(rows);
        await options.repository.markChecked(
          batch.map((p) => p.id),
          new Date(now()).toISOString(),
        );
        summary.saved += rows.length;
        summary.missing += batch.length - rows.length;
        processed += batch.length;
      } catch (error) {
        // Leave the batch unmarked: it stays due and the next run tries it again.
        if (error instanceof StoreError && (error.kind === "blocked" || error.kind === "region")) {
          // A wrong region or a block will not fix itself inside this run.
          stop ??= "store-blocked";
          summary.error = error.message;
          return;
        }
        consecutiveFailures++;
        summary.error = describe(error);
        if (!(error instanceof StoreError)) {
          // Not the store's fault (our database, a bug): do not hammer the store.
          stop ??= "error";
          return;
        }
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          stop ??= "store-failing";
          return;
        }
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.max(options.concurrency ?? DEFAULT_CONCURRENCY, 1) }, worker),
  );

  summary.pending = summary.due - summary.saved - summary.missing;
  if (summary.pending > 0) {
    summary.reason = stop ?? "error";
    summary.status = processed > 0 ? "partial" : "failed";
  }
  return summary;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

/** Snapshot every store, each independently: one store failing never hides the other's prices. */
export async function runPriceSnapshots(options: RunOptions): Promise<StoreRunSummary[]> {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? DEFAULT_BUDGET_MS);
  return Promise.all(options.adapters.map((adapter) => runStore(adapter, options, deadline)));
}
