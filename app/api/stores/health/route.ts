import { NextResponse } from "next/server";
import { getStoreAdapters, type RegionCheck, type StoreAdapter } from "@/lib/stores";

// Proves, from wherever this runs (Vercel included), that each store answers,
// that Carrefour's region is confirmed as Córdoba Capital, and that a search
// returns priced products. It is public, so it returns counts and statuses,
// never products, and it reuses one result for five minutes so repeated hits
// cannot turn into store traffic.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Run close to Argentina: Dino refused requests from Vercel's default region.
export const preferredRegion = "gru1";

const CACHE_MS = 5 * 60 * 1000;

interface StoreHealth {
  store: string;
  ok: boolean;
  region: RegionCheck;
  sample: { query: string; products: number; priced: number; error?: string };
  elapsedMs: number;
}

interface Health {
  ok: boolean;
  checkedAt: string;
  stores: StoreHealth[];
}

let cached: { at: number; pending: Promise<Health> } | undefined;

async function probe(adapter: StoreAdapter): Promise<StoreHealth> {
  const started = Date.now();
  const query = "leche";
  const region = await adapter.checkRegion();
  const sample: StoreHealth["sample"] = { query, products: 0, priced: 0 };
  if (region.ok) {
    try {
      const { products } = await adapter.search(query, { limit: 5 });
      sample.products = products.length;
      sample.priced = products.filter((p) => p.price > 0).length;
    } catch (error) {
      sample.error = error instanceof Error ? error.message : "Unknown error";
    }
  }
  return {
    store: adapter.id,
    ok: region.ok && sample.priced > 0,
    region,
    sample,
    elapsedMs: Date.now() - started,
  };
}

async function run(): Promise<Health> {
  const stores = await Promise.all(getStoreAdapters().map(probe));
  return { ok: stores.every((s) => s.ok), checkedAt: new Date().toISOString(), stores };
}

export async function GET() {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const entry = { at: Date.now(), pending: run() };
    cached = entry;
    // A failed probe must not be remembered for five minutes.
    entry.pending.catch(() => {
      if (cached === entry) cached = undefined;
    });
  }
  const health = await cached.pending;
  return NextResponse.json(health, {
    status: health.ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
