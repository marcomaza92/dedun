/**
 * `synced_lookups` of the Supabase stand-in: what `pnpm sync:prices` saved.
 * Tests write rows directly, so they can choose how old they are. Also the
 * `dino_sync_queue` database function, which says what the command looks up;
 * `supabase/tests/synced_lookups.sql` covers the real one.
 */
import { matches } from "./fake-lists.mjs";

const rows = new Map();
/** `scanned_barcodes`: barcodes waiting for a Dino price. */
const scanned = new Map();

export async function scannedBarcodes(req, res, url, { send, readJson }) {
  if (req.method === "POST") {
    for (const row of [await readJson(req)].flat()) scanned.set(row.barcode, row);
    return send(res, 201, []);
  }
  return send(res, 200, [...scanned.values()].filter((row) => matches(row, url.searchParams)));
}

export async function syncedLookups(req, res, url, { send, readJson }) {
  if (req.method === "POST") {
    for (const row of [await readJson(req)].flat()) {
      rows.set(`${row.store}:${row.kind}:${row.term}`, row);
    }
    return send(res, 201, []);
  }
  // `products=cs.[{"barcode":"…"}]`: the lookups whose answer has that barcode.
  const params = new URLSearchParams(url.searchParams);
  const contains = params.get("products");
  params.delete("products");
  const codes = contains ? JSON.parse(contains.replace(/^cs\./, "")).map((p) => p.barcode) : [];
  const found = [...rows.values()]
    .filter((row) => matches(row, params))
    .filter((row) => codes.every((code) => row.products.some((p) => p.barcode === code)))
    .sort((a, b) => b.fetched_at.localeCompare(a.fetched_at));
  const limit = url.searchParams.get("limit");
  return send(res, 200, found.slice(0, limit ? Number(limit) : undefined));
}

/**
 * Every typed name, the barcode of every product chosen, pinned or bought, and
 * the scanned barcodes not looked up since they were asked for.
 */
export function dinoSyncQueue({ p_since, p_limit }, users, products) {
  const wanted = new Map();
  const want = (kind, term) => term && wanted.set(`dino:${kind}:${term}`, { kind, term });
  for (const { tables } of users) {
    for (const item of tables.list_items) {
      want("name", item.name.trim().replace(/\s+/g, " ").toLowerCase());
    }
    const used = new Set(
      [
        ...tables.item_matches,
        ...tables.aliases,
        ...tables.favorites.filter((favorite) => favorite.pinned),
        ...tables.purchase_lines,
      ].map((row) => row.product_id),
    );
    for (const { id, barcode } of products) {
      if (used.has(id) && /^\d{8,14}$/.test(barcode ?? "")) want("barcode", barcode);
    }
  }
  for (const { barcode, requested_at } of scanned.values()) {
    const done = rows.get(`dino:barcode:${barcode}`);
    if (!done || Date.parse(done.fetched_at) < Date.parse(requested_at)) want("barcode", barcode);
  }
  const askedAt = (key) => Date.parse(rows.get(key)?.fetched_at ?? 0);
  return [...wanted]
    .filter(([key]) => !rows.has(key) || askedAt(key) < Date.parse(p_since))
    .sort(
      ([a, x], [b, y]) =>
        askedAt(a) - askedAt(b) || y.kind.localeCompare(x.kind) || x.term.localeCompare(y.term),
    )
    .slice(0, p_limit)
    .map(([, row]) => row);
}
