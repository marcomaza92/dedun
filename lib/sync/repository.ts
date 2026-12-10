import type { SupabaseClient } from "@supabase/supabase-js";
import { saveToCatalog } from "@/lib/catalog/save";
import { CORDOBA_CAPITAL } from "@/lib/stores/types";
import { QUEUE_LIMIT, type LookupKind, type LookupResult, type SyncQueue } from "./protocol";

// Server-only, with the service role. Needs migration
// `20261210140000_synced_lookups.sql`.

function fail(action: string, error: { message: string }): never {
  throw new Error(`Sync ${action} failed: ${error.message}`);
}

/** What has not been looked up yet today (UTC, like price snapshots). */
export async function readQueue(db: SupabaseClient, now = new Date()): Promise<SyncQueue> {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const { data, error } = await db.rpc("dino_sync_queue", {
    p_since: today.toISOString(),
    p_limit: QUEUE_LIMIT,
  });
  if (error) fail("queue", error);
  const rows = (data ?? []) as { kind: LookupKind; term: string }[];
  // Only these two columns ever leave the server.
  return {
    names: rows.filter((row) => row.kind === "name").map((row) => row.term),
    barcodes: rows.filter((row) => row.kind === "barcode").map((row) => row.term),
  };
}

/**
 * Saves the products and today's prices, then what each lookup was answered
 * with. In that order: if the second write fails, the lookup stays in the queue
 * and the retry only overwrites today's prices.
 */
export async function saveResults(
  db: SupabaseClient,
  results: readonly LookupResult[],
  now = new Date(),
): Promise<void> {
  const fetchedAt = now.toISOString();
  await saveToCatalog(
    db,
    results.flatMap((result) => result.products.map((product) => ({ product, fetchedAt }))),
    CORDOBA_CAPITAL.postalCode,
  );
  const { error } = await db.from("synced_lookups").upsert(
    results.map((result) => ({
      store: "dino",
      kind: result.kind,
      term: result.term,
      products: result.products,
      fetched_at: fetchedAt,
    })),
    { onConflict: "store,kind,term" },
  );
  if (error) fail("save", error);
}
