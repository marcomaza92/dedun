import { createClient } from "@supabase/supabase-js";
import type { SnapshotRepository } from "./run";

export interface SupabaseSnapshotOptions {
  url: string;
  serviceRoleKey: string;
}

function fail(action: string, error: { message: string }): never {
  throw new Error(`Snapshot ${action} failed: ${error.message}`);
}

/**
 * Reads the queue and writes snapshots with the service role. Server-only: the
 * key bypasses row-level security. Needs migration `20261206132000_price_snapshots.sql`.
 */
export function createSupabaseSnapshotRepository(options: SupabaseSnapshotOptions): SnapshotRepository {
  const supabase = createClient(options.url, options.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async listDue(store, olderThanMs, limit) {
      const { data, error } = await supabase.rpc("store_products_due_for_snapshot", {
        p_store: store,
        p_older_than: `${Math.round(olderThanMs / 1000)} seconds`,
        p_limit: limit,
      });
      if (error) fail("queue", error);
      return (data ?? []).map((row: { id: string; store_product_id: string; barcode: string }) => ({
        id: row.id,
        storeProductId: row.store_product_id,
        barcode: row.barcode,
      }));
    },

    async saveSnapshots(rows) {
      const { error } = await supabase.from("price_snapshots").upsert(
        rows.map((row) => ({
          store_product_id: row.storeProductId,
          price: row.price,
          list_price: row.listPrice,
          sold_by_weight: row.soldByWeight,
          in_stock: row.inStock,
          region_postal_code: row.regionPostalCode,
          fetched_at: row.fetchedAt,
        })),
        { onConflict: "store_product_id,region_postal_code,snapshot_date", ignoreDuplicates: true },
      );
      if (error) fail("save", error);
    },

    async markChecked(ids, at) {
      const { error } = await supabase
        .from("store_products")
        .update({ snapshot_checked_at: at })
        .in("id", [...ids]);
      if (error) fail("mark", error);
    },
  };
}
