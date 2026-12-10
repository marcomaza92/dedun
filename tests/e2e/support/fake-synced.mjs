/**
 * `synced_lookups` of the Supabase stand-in: what `pnpm sync:prices` saved.
 * Tests write rows directly, so they can choose how old they are.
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
