import type { SupabaseClient } from "@supabase/supabase-js";
import { saveToCatalog } from "@/lib/catalog/save";
import type { StoreService } from "@/lib/stores";
import { createSupabaseSavedLookups } from "@/lib/stores/saved-repository";
import { CORDOBA_CAPITAL } from "@/lib/stores/types";
import { loadCatalogEntries } from "../../choose/_lib/matches";
import type { Sources } from "./lookup";

// Server-only.

type Deps = {
  /** The signed-in user's client. */
  db: SupabaseClient;
  /** Service role: writes the catalog, reads what the sync saved. */
  catalog: SupabaseClient;
  stores: StoreService;
  userId: string;
};

export function createSources({ db, catalog, stores, userId }: Deps): Sources {
  return {
    async saved(barcode) {
      const [product, synced] = await Promise.all([
        db.from("products").select("id, name").eq("barcode", barcode).limit(1),
        createSupabaseSavedLookups(catalog).byBarcodes([barcode]),
      ]);
      if (product.error) throw new Error(product.error.message);
      const known = (product.data as { id: string; name: string }[])[0];
      const entries = known ? await loadCatalogEntries(db, [known.id]) : [];

      const prices: Awaited<ReturnType<Sources["saved"]>>["prices"] = {};
      // One product can have several codes in a store: the last one seen wins.
      for (const { store, price, fetchedAt } of entries) {
        if (price === null || fetchedAt === null) continue;
        const seenAt = new Date(fetchedAt).toISOString();
        const other = prices[store];
        if (!other || other.seenAt < seenAt) prices[store] = { price, seenAt };
      }

      const dino = synced.get(barcode);
      if (dino?.product && (!prices.dino || prices.dino.seenAt < dino.fetchedAt)) {
        prices.dino = { price: dino.product.price, seenAt: dino.fetchedAt };
      }
      return { name: known?.name ?? dino?.product?.name ?? null, prices };
    },

    async askCarrefour(barcode) {
      try {
        const [outcome] = await stores.lookupBarcodes(userId, [barcode], { stores: ["carrefour"] });
        if (outcome.status !== "ok") return { status: "failed" };
        const { products, fetchedAt } = outcome.result;
        const product = products.find((p) => p.barcode === barcode);
        if (!product) return { status: "not-sold" };
        // The server read it from the store, so the next scan can use it.
        await saveToCatalog(catalog, [{ product, fetchedAt }], CORDOBA_CAPITAL.postalCode).catch(
          (error) => console.error("could not save a scanned product", error),
        );
        return { status: "found", name: product.name, price: product.price, seenAt: fetchedAt };
      } catch (error) {
        // The search limit, most likely.
        console.error("could not ask Carrefour about a barcode", error);
        return { status: "failed" };
      }
    },

    async wantDinoPrice(barcode) {
      const { error } = await catalog
        .from("scanned_barcodes")
        .upsert({ barcode, requested_at: new Date().toISOString() }, { onConflict: "barcode" });
      if (error) throw new Error(error.message);
    },
  };
}
