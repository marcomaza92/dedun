import { StoreError, type StoreOutcome, type StoreService } from "@/lib/stores";
import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { normalizeQuery } from "./query";
import {
  BATCH_SIZE,
  MAX_ITEM_NAME_LENGTH,
  type BatchItemResult,
  type BatchRequestItem,
  type BatchResponse,
  type StoreResult,
} from "./types";

// Server side of a batch. The browser sends only item ids, names and store
// names; the user id comes from the session, never from the request.

/** Candidates kept per store and item: enough for the top-5 lists of DEV-09 to filter. */
export const CANDIDATES_PER_STORE = 12;

function isStoreId(value: unknown): value is StoreId {
  return typeof value === "string" && (STORE_IDS as readonly string[]).includes(value);
}

/** `null` when the request is not something we would send. */
export function parseBatchRequest(input: unknown): BatchRequestItem[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > BATCH_SIZE) return null;
  const items: BatchRequestItem[] = [];
  const ids = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "object" || raw === null) return null;
    const { id, name, stores } = raw as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || id.length > 100 || ids.has(id)) return null;
    if (typeof name !== "string") return null;
    const query = normalizeQuery(name);
    if (query === "" || query.length > MAX_ITEM_NAME_LENGTH) return null;
    let asked: StoreId[] | undefined;
    if (stores !== undefined) {
      if (!Array.isArray(stores) || stores.length === 0 || !stores.every(isStoreId)) return null;
      asked = [...new Set(stores)];
    }
    ids.add(id);
    items.push({ id, name: query, stores: asked });
  }
  return items;
}

function fromOutcome(outcome: StoreOutcome): StoreResult {
  if (outcome.status === "ok") {
    return {
      status: "ok",
      products: outcome.result.products,
      ranking: outcome.result.ranking,
      fetchedAt: outcome.result.fetchedAt,
      ...(outcome.result.saved && { saved: true }),
    };
  }
  return {
    status: "error",
    kind: outcome.error.kind,
    ...(outcome.error.retryAfterMs !== undefined && { retryAfterMs: outcome.error.retryAfterMs }),
  };
}

async function priceItem(
  service: StoreService,
  userId: string,
  item: BatchRequestItem,
  signal?: AbortSignal,
): Promise<BatchItemResult> {
  const asked = item.stores ?? [...STORE_IDS];
  try {
    const outcomes = await service.search(userId, item.name, {
      stores: asked,
      limit: CANDIDATES_PER_STORE,
      signal,
    });
    const stores: BatchItemResult["stores"] = {};
    for (const outcome of outcomes) stores[outcome.store] = fromOutcome(outcome);
    // A store the service did not answer for must not look like a priced item.
    for (const store of asked) stores[store] ??= { status: "error", kind: "unavailable" };
    return { id: item.id, stores };
  } catch (error) {
    // The service throws (instead of returning outcomes) when the user's limit
    // is reached or the input is refused: every asked store gets that error.
    const kind = error instanceof StoreError ? error.kind : "unavailable";
    const retryAfterMs = error instanceof StoreError ? error.retryAfterMs : undefined;
    const failed: StoreResult = {
      status: "error",
      kind,
      ...(retryAfterMs !== undefined && { retryAfterMs }),
    };
    return { id: item.id, stores: Object.fromEntries(asked.map((store) => [store, failed])) };
  }
}

/**
 * Searches each item in the asked stores. Items run side by side; the store
 * service keeps the requests in flight per store low and counts each search
 * against the user's limit.
 */
export async function priceBatch(
  service: StoreService,
  userId: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<BatchResponse> {
  const items = parseBatchRequest(input);
  if (!items) return { ok: false, reason: "invalid" };
  return { ok: true, items: await Promise.all(items.map((item) => priceItem(service, userId, item, signal))) };
}
