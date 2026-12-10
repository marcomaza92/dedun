/**
 * The shared catalog of the Supabase stand-in: `products`, `store_products`
 * and `price_snapshots`. Like the real database, signed-in users read and only
 * the service role writes.
 */
import { randomUUID } from "node:crypto";

export const SERVICE_KEY = "fake-service-key";

const tables = { products: [], store_products: [], price_snapshots: [] };

export const CATALOG_TABLES = Object.keys(tables);

const day = (instant) => instant.slice(0, 10);

/** The columns that make a row the same row, per table. */
const KEYS = {
  products: (row) => row.barcode ?? row.id,
  store_products: (row) => `${row.store}:${row.store_product_id}`,
  price_snapshots: (row) =>
    `${row.store_product_id}:${row.region_postal_code}:${day(row.fetched_at)}`,
};

export const catalogProducts = () => tables.products;

/** Makes the prices of these store codes look like they were seen long ago. */
export function ageSnapshots(storeProductIds) {
  const ids = new Set(
    tables.store_products
      .filter((row) => storeProductIds.includes(row.store_product_id))
      .map((row) => row.id),
  );
  for (const row of tables.price_snapshots) {
    if (ids.has(row.store_product_id)) row.fetched_at = "2026-01-01T00:00:00.000Z";
  }
}

/** Newest first, filtered and cut as `price_snapshots.*` parameters ask. */
function embed(table, row, params) {
  if (table !== "store_products") return row;
  const product = tables.products.find((p) => p.id === row.product_id);
  const since = params.get("price_snapshots.fetched_at")?.replace(/^gte\./, "");
  const limit = params.get("price_snapshots.limit");
  const snapshots = tables.price_snapshots
    .filter((s) => s.store_product_id === row.id)
    .filter((s) => !since || Date.parse(s.fetched_at) >= Date.parse(since))
    .sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
    .slice(0, limit ? Number(limit) : undefined);
  return { ...row, products: product ?? null, price_snapshots: snapshots };
}

export async function catalogTable(req, res, url, table, isService, { send, readJson, matches }) {
  const single = req.headers.accept?.includes("vnd.pgrst.object");
  const reply = (rows, status) => {
    const body = rows.map((row) => embed(table, row, url.searchParams));
    return send(res, status, single ? body[0] : body);
  };

  if (req.method === "GET") {
    return reply(
      tables[table].filter((row) => matches(row, url.searchParams)),
      200,
    );
  }
  if (req.method !== "POST") return send(res, 405, { message: "not supported" });
  if (!isService) return send(res, 403, { code: "42501", message: "permission denied" });

  const ignore = req.headers.prefer?.includes("resolution=ignore-duplicates");
  const saved = [];
  for (const values of [await readJson(req)].flat()) {
    const row = { id: randomUUID(), ...values };
    const existing = tables[table].find((other) => KEYS[table](other) === KEYS[table](row));
    if (!existing) {
      tables[table].push(row);
      saved.push(row);
    } else if (!ignore) {
      Object.assign(existing, values);
      saved.push(existing);
    }
  }
  return reply(saved, 201);
}
