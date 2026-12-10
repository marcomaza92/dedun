import type { SupabaseClient } from "@supabase/supabase-js";
import type { SavedBarcode, SavedLookups } from "./saved";
import type { StoreProduct } from "./types";

// Reads `synced_lookups` (migration `20261210140000_synced_lookups.sql`) with
// the service role. Server-only. The rows were validated when they were saved.

type Row = { term: string; products: StoreProduct[]; fetched_at: string };

/** Timestamps in one shape, so they can be compared as text. */
const iso = (instant: string) => new Date(instant).toISOString();

function check(error: { message: string } | null) {
  if (error) throw new Error(`Saved prices read failed: ${error.message}`);
}

export function createSupabaseSavedLookups(db: SupabaseClient): SavedLookups {
  const table = () =>
    db.from("synced_lookups").select("term, products, fetched_at").eq("store", "dino");

  return {
    async byName(term) {
      const { data, error } = await table().eq("kind", "name").eq("term", term).limit(1);
      check(error);
      const row = (data as Row[])[0];
      return row ? { products: row.products, fetchedAt: iso(row.fetched_at) } : null;
    },

    async byBarcodes(barcodes) {
      const found = new Map<string, SavedBarcode>();
      const keep = (code: string, row: Row) => {
        const fetchedAt = iso(row.fetched_at);
        const known = found.get(code);
        if (known && known.fetchedAt >= fetchedAt) return;
        const product = row.products.find((p) => p.barcode === code) ?? null;
        found.set(code, { product, fetchedAt });
      };

      const own = await table().eq("kind", "barcode").in("term", [...barcodes]);
      check(own.error);
      for (const row of own.data as Row[]) keep(row.term, row);

      // A product just picked from a search has not been looked up by barcode
      // yet, but the search that showed it was saved.
      await Promise.all(
        barcodes.map(async (code) => {
          const { data, error } = await table()
            .eq("kind", "name")
            .contains("products", JSON.stringify([{ barcode: code }]))
            .order("fetched_at", { ascending: false })
            .limit(1);
          check(error);
          for (const row of data as Row[]) keep(code, row);
        }),
      );
      return found;
    },
  };
}
