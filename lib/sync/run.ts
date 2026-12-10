import { StoreError } from "@/lib/stores/errors";
import type { StoreAdapter } from "@/lib/stores/types";
import {
  MAX_PRODUCTS_PER_LOOKUP,
  parseProduct,
  type Lookup,
  type LookupResult,
  type SyncQueue,
} from "./protocol";

// The work of `pnpm sync:prices`: ask the app what to look up, ask Dino one
// thing at a time, send the answers back.

/** Politeness towards Dino: requests start at least this far apart. */
export const MIN_INTERVAL_MS = 1000;
/** Answers are sent this often, so an interrupted run keeps most of its work. */
export const SEND_EVERY = 10;
/** A refusal is Dino saying no. After this many in a row, stop asking. */
export const MAX_REFUSALS_IN_A_ROW = 3;

export interface SyncApi {
  queue(): Promise<SyncQueue>;
  send(results: LookupResult[]): Promise<void>;
}

export interface SyncSummary {
  /** How many things the app asked for. */
  queued: number;
  /** How many Dino was asked about: `saved + notFound + failed`. */
  lookedUp: number;
  saved: number;
  notFound: number;
  failed: number;
  /** Why the run ended before the queue did. */
  stopped?: { reason: "refused" } | { reason: "app"; message: string };
}

export interface RunSyncOptions {
  api: SyncApi;
  /** The Dino adapter, with retries off so one lookup is one request. */
  dino: Pick<StoreAdapter, "search" | "lookupBarcodes">;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const describe = (error: unknown) => (error instanceof Error ? error.message : "Unknown error");

/** Throws only when the queue cannot be read; everything later ends in the summary. */
export async function runSync(options: RunSyncOptions): Promise<SyncSummary> {
  const { api, dino, now = Date.now, wait = sleep, log = () => {} } = options;
  const queue = await api.queue();
  const lookups: Lookup[] = [
    ...queue.names.map((term): Lookup => ({ kind: "name", term })),
    ...queue.barcodes.map((term): Lookup => ({ kind: "barcode", term })),
  ];
  const summary: SyncSummary = {
    queued: lookups.length,
    lookedUp: 0,
    saved: 0,
    notFound: 0,
    failed: 0,
  };
  if (lookups.length > 0) {
    log(`Looking up ${queue.names.length} names and ${queue.barcodes.length} barcodes on Dino…`);
  }

  let pending: LookupResult[] = [];
  /** `false` when the app would not take them, so asking Dino for more is wasted. */
  async function send(): Promise<boolean> {
    if (pending.length === 0) return true;
    const batch = pending;
    pending = [];
    try {
      await api.send(batch);
    } catch (error) {
      summary.failed += batch.length;
      summary.stopped ??= { reason: "app", message: describe(error) };
      return false;
    }
    const found = batch.filter((result) => result.products.length > 0).length;
    summary.saved += found;
    summary.notFound += batch.length - found;
    log(`${summary.lookedUp} of ${summary.queued} done`);
    return true;
  }

  let refusals = 0;
  let lastStart: number | undefined;
  for (const { kind, term } of lookups) {
    if (lastStart !== undefined) {
      const early = lastStart + MIN_INTERVAL_MS - now();
      if (early > 0) await wait(early);
    }
    lastStart = now();
    summary.lookedUp++;

    try {
      const answer =
        kind === "name"
          ? await dino.search(term, { limit: MAX_PRODUCTS_PER_LOOKUP })
          : await dino.lookupBarcodes([term]);
      refusals = 0;
      const products = answer.products
        .flatMap((product) => parseProduct(product) ?? [])
        .slice(0, MAX_PRODUCTS_PER_LOOKUP);
      pending.push({ kind, term, products });
    } catch (error) {
      summary.failed++;
      refusals = error instanceof StoreError && error.kind === "blocked" ? refusals + 1 : 0;
      log(`Failed "${term}": ${describe(error)}`);
      if (refusals >= MAX_REFUSALS_IN_A_ROW) {
        summary.stopped = { reason: "refused" };
        break;
      }
    }

    if (pending.length >= SEND_EVERY && !(await send())) break;
  }
  // Whatever Dino did answer is still worth saving.
  await send();
  return summary;
}

/** The lines printed at the end of a run. */
export function formatSummary(summary: SyncSummary): string {
  if (summary.queued === 0) return "Nothing to look up: today's prices are already saved.";
  const lines = [
    `Looked up ${summary.lookedUp} of ${summary.queued}: ${summary.saved} saved, ` +
      `${summary.notFound} not found, ${summary.failed} failed.`,
  ];
  if (summary.stopped?.reason === "refused") {
    lines.push(
      `Stopped: Dino refused ${MAX_REFUSALS_IN_A_ROW} requests in a row. ` +
        "Wait a while and run it again from a home connection.",
    );
  } else if (summary.stopped) {
    lines.push(`Stopped: the app did not save the prices. ${summary.stopped.message}`);
  }
  return lines.join("\n");
}
