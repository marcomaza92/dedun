import type { StoreErrorKind } from "@/lib/stores/errors";
import type { Ranking, StoreId, StoreProduct } from "@/lib/stores/types";

// Shared by the server action, the batch runner and (later) the choice
// screen. Everything here is plain data: it crosses the server-action
// boundary and is saved in the browser.

/** PTS section 4: pricing runs in batches of 20 items. */
export const BATCH_SIZE = 20;
export const MAX_ITEM_NAME_LENGTH = 200;

export interface PricingItem {
  id: string;
  /** What the user typed. It is the search text. */
  name: string;
}

export type StoreResult =
  | {
      status: "ok";
      /** Empty means the store answered and sells nothing like it. */
      products: StoreProduct[];
      ranking: Ranking;
      fetchedAt: string;
      /** The store could not be asked: a price saved earlier, as old as `fetchedAt`. */
      saved?: true;
    }
  | {
      status: "error";
      /** A failed request is never shown as "no results". */
      kind: StoreErrorKind;
      retryAfterMs?: number;
    };

/** What pricing found for one item: candidates per store, not a choice. */
export interface ItemPricing {
  itemId: string;
  /** Normalized search text. A different text means the result is stale. */
  query: string;
  stores: Partial<Record<StoreId, StoreResult>>;
}

export interface BatchRequestItem extends PricingItem {
  /** Stores to ask. Omitted means all of them. */
  stores?: StoreId[];
}

export interface BatchItemResult {
  id: string;
  stores: Partial<Record<StoreId, StoreResult>>;
}

export type BatchResponse =
  | { ok: true; items: BatchItemResult[] }
  | { ok: false; reason: "unauthenticated" | "invalid" };

export type PriceBatch = (
  items: BatchRequestItem[],
  signal?: AbortSignal,
) => Promise<BatchResponse>;

/** Where results are kept between batches and between visits. */
export interface PricingStorage {
  load(listId: string): Promise<Map<string, ItemPricing>>;
  /** Merge these items into what is saved for the list. */
  save(listId: string, results: ItemPricing[]): Promise<void>;
  clear(listId: string): Promise<void>;
}

/** Why a run stopped before the end. All of them can be resumed. */
export type PauseReason =
  | { kind: "network" }
  | { kind: "unauthenticated" }
  | { kind: "limit"; retryAfterMs?: number }
  /** The server refused what this build sent. Retrying the same request will not help. */
  | { kind: "rejected" }
  | { kind: "aborted" };

export interface PricingProgress {
  /** Items every store has answered, "we do not have that price yet" included. */
  done: number;
  /** Items that have an answer from some store but an error from another. */
  failed: number;
  /** Items still waiting for a first answer. */
  pending: number;
  total: number;
  /** Items among `done` whose Dino price has not been synced yet. */
  unsynced?: number;
  /** When the oldest saved (not live) price in use was seen. */
  savedAt?: string;
  /** Batches finished in this run, and how many this run has. */
  batch: number;
  batches: number;
}

export type PricingRunResult =
  | { status: "complete"; progress: PricingProgress; saved: boolean }
  | { status: "incomplete"; progress: PricingProgress; saved: boolean }
  | { status: "paused"; reason: PauseReason; progress: PricingProgress; saved: boolean };
