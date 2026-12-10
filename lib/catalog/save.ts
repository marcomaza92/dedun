import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { resolveProductSize } from "@/lib/measures";
import type { StoreId, StoreProduct } from "@/lib/stores/types";

// The shared catalog (PTS section 4: signed-in users read, only the server
// writes). Only products the server itself read from a store, or that
// `pnpm sync:prices` sent with `SYNC_TOKEN`, may be saved here, never what a
// browser says a product is.

/** A product as a store described it, and when. */
export type Sighting = { product: StoreProduct; fetchedAt: string };

export const productKey = (store: StoreId, storeProductId: string) => `${store}:${storeProductId}`;

/** Service-role client, which bypasses row-level security. Server-only. */
export function createCatalogClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new Error("Supabase URL or service role key is missing");
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function check(action: string, error: { message: string } | null) {
  if (error) throw new Error(`Catalog ${action} failed: ${error.message}`);
}

function productRow(product: StoreProduct) {
  const size = resolveProductSize({ name: product.name, structured: product.structuredSize });
  const amount = size.status === "known" ? Math.round(size.total.amount * 1000) / 1000 : 0;
  return {
    barcode: product.barcode,
    name: product.name,
    brand: product.brand,
    category: product.category,
    content_amount: size.status === "known" && amount > 0 ? amount : null,
    content_unit: size.status === "known" && amount > 0 ? size.total.unit : null,
    pack_count: size.status === "known" ? Math.max(1, Math.round(size.packCount)) : 1,
  };
}

type Link = { id: string; product_id: string; store: StoreId; store_product_id: string };

/**
 * Saves each product and today's price for it. The same barcode in both stores
 * is one product. Returns the product id for every `productKey`.
 */
export async function saveToCatalog(
  db: SupabaseClient,
  sightings: readonly Sighting[],
  postalCode: string,
): Promise<Map<string, string>> {
  const wanted = new Map(
    sightings.map((s) => [productKey(s.product.store, s.product.storeProductId), s]),
  );
  if (wanted.size === 0) return new Map();
  const skus = [...new Set([...wanted.values()].map((s) => s.product.storeProductId))];

  const readLinks = async () => {
    const { data, error } = await db
      .from("store_products")
      .select("id, product_id, store, store_product_id")
      .in("store_product_id", skus);
    check("read", error);
    return new Map(
      (data as Link[]).map((row) => [productKey(row.store, row.store_product_id), row]),
    );
  };

  let links = await readLinks();
  const unlinked = [...wanted].filter(([key]) => !links.has(key)).map(([, s]) => s.product);

  if (unlinked.length > 0) {
    const coded = new Map(unlinked.flatMap((p) => (p.barcode ? [[p.barcode, p] as const] : [])));
    const byBarcode = new Map<string, string>();
    if (coded.size > 0) {
      const added = await db
        .from("products")
        .upsert([...coded.values()].map(productRow), {
          onConflict: "barcode",
          ignoreDuplicates: true,
        });
      check("product save", added.error);
      const { data, error } = await db
        .from("products")
        .select("id, barcode")
        .in("barcode", [...coded.keys()]);
      check("product read", error);
      for (const row of data as { id: string; barcode: string }[]) byBarcode.set(row.barcode, row.id);
    }

    const rows = [];
    for (const product of unlinked) {
      let productId = product.barcode ? byBarcode.get(product.barcode) : undefined;
      if (!productId) {
        const { data, error } = await db
          .from("products")
          .insert(productRow(product))
          .select("id")
          .single();
        check("product save", error);
        productId = (data as { id: string }).id;
      }
      rows.push({
        product_id: productId,
        store: product.store,
        store_product_id: product.storeProductId,
        url: product.url,
      });
    }
    const added = await db
      .from("store_products")
      .upsert(rows, { onConflict: "store,store_product_id", ignoreDuplicates: true });
    check("link save", added.error);
    links = await readLinks();
  }

  const prices = [...wanted].flatMap(([key, { product, fetchedAt }]) => {
    const link = links.get(key);
    return link && product.price > 0
      ? [
          {
            store_product_id: link.id,
            price: product.price,
            list_price: product.listPrice,
            sold_by_weight: product.soldByWeight,
            in_stock: product.inStock,
            region_postal_code: postalCode,
            fetched_at: fetchedAt,
          },
        ]
      : [];
  });
  if (prices.length > 0) {
    // One snapshot per day: a later price the same day replaces the earlier one.
    const { error } = await db
      .from("price_snapshots")
      .upsert(prices, { onConflict: "store_product_id,region_postal_code,snapshot_date" });
    check("price save", error);
  }

  return new Map(
    [...wanted.keys()].flatMap((key) => {
      const link = links.get(key);
      return link ? [[key, link.product_id] as const] : [];
    }),
  );
}
