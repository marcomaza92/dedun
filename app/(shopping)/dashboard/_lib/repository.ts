import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActivityKind } from "@/lib/activity/record";
import type { BaseUnit } from "@/lib/measures";
import type { StoreId } from "@/lib/stores/types";
import {
  buildDashboard,
  daysAgo,
  FRESH_DAYS,
  months,
  RECENT_DAYS,
  recentProductIds,
  topProducts,
} from "./derive";
import type { ActivityEvent, Dashboard, Product, Purchase } from "./model";

// Runs as the signed-in user, so row-level security decides what is visible.

/** What one request returns at most. A cut-off answer would give wrong totals. */
const PAGE = 1000;
/** Keeps the request address within limits. */
const CHUNK = 100;

async function everyRow<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = data as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

function chunks<T>(list: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, n) =>
    list.slice(n * CHUNK, (n + 1) * CHUNK),
  );
}

type EventRow = { product_id: string; kind: ActivityKind; occurred_at: string };

async function loadEvents(db: SupabaseClient, now: Date): Promise<ActivityEvent[]> {
  const rows = await everyRow<EventRow>((from, to) =>
    db
      .from("product_events")
      .select("product_id, kind, occurred_at")
      .gte("occurred_at", daysAgo(now, RECENT_DAYS).toISOString())
      .order("occurred_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return rows.map((row) => ({
    productId: row.product_id,
    kind: row.kind,
    occurredAt: row.occurred_at,
  }));
}

type PurchaseRow = {
  store: StoreId | null;
  purchased_at: string;
  created_at: string;
  purchase_lines: {
    product_id: string | null;
    name: string;
    category: string | null;
    quantity: number;
    unit_price: number | null;
    measure_id: string | null;
  }[];
};

export async function loadPurchases(db: SupabaseClient): Promise<Purchase[]> {
  const rows = await everyRow<PurchaseRow>((from, to) =>
    db
      .from("purchases")
      .select(
        "store, purchased_at, created_at, purchase_lines(product_id, name, category, quantity, unit_price, measure_id)",
      )
      .order("purchased_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return rows.map((row) => ({
    store: row.store,
    date: row.purchased_at,
    createdAt: row.created_at,
    lines: row.purchase_lines.map((line) => ({
      productId: line.product_id,
      name: line.name,
      category: line.category,
      quantity: Number(line.quantity),
      unitPrice: line.unit_price === null ? null : Number(line.unit_price),
      measureId: line.measure_id,
    })),
  }));
}

type StoreProductRow = {
  product_id: string;
  store: StoreId;
  products: {
    name: string;
    brand: string | null;
    category: string | null;
    content_amount: number | null;
    content_unit: BaseUnit | null;
  } | null;
  price_snapshots: {
    price: number;
    fetched_at: string;
    sold_by_weight: boolean | null;
    in_stock: boolean | null;
  }[];
};

/** Adds these products, with their prices since `since`, to `into`. */
async function loadProducts(
  db: SupabaseClient,
  ids: readonly string[],
  since: string,
  into: Map<string, Product>,
): Promise<void> {
  for (const chunk of chunks(ids.filter((id) => !into.has(id)))) {
    const rows = await everyRow<StoreProductRow>((from, to) =>
      db
        .from("store_products")
        .select(
          "product_id, store, products(name, brand, category, content_amount, content_unit), price_snapshots(price, fetched_at, sold_by_weight, in_stock)",
        )
        .in("product_id", chunk)
        .gte("price_snapshots.fetched_at", since)
        .order("id")
        .range(from, to),
    );
    for (const row of rows) {
      const info = row.products;
      if (!info) continue;
      const product = into.get(row.product_id) ?? {
        id: row.product_id,
        name: info.name,
        brand: info.brand,
        category: info.category,
        content:
          info.content_amount && info.content_unit
            ? { amount: Number(info.content_amount), unit: info.content_unit }
            : null,
        prices: [],
      };
      product.prices.push(
        ...row.price_snapshots.map((snapshot) => ({
          store: row.store,
          price: Number(snapshot.price),
          fetchedAt: snapshot.fetched_at,
          soldByWeight: snapshot.sold_by_weight ?? false,
          inStock: snapshot.in_stock ?? null,
        })),
      );
      into.set(row.product_id, product);
    }
  }
}

/** Every product in these categories: the candidates for "try another one". */
async function idsInCategories(db: SupabaseClient, categories: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const chunk of chunks(categories)) {
    const rows = await everyRow<{ id: string }>((from, to) =>
      db.from("products").select("id").in("category", chunk).order("id").range(from, to),
    );
    ids.push(...rows.map((row) => row.id));
  }
  return ids;
}

export async function loadDashboard(db: SupabaseClient, now = new Date()): Promise<Dashboard> {
  const [events, purchases] = await Promise.all([loadEvents(db, now), loadPurchases(db)]);

  // Far enough back for the previous month and for any price still fresh. A day
  // of margin covers the time zone at the start of the month.
  const monthStart = new Date(`${months(now).previous}-01T00:00:00Z`);
  const since = new Date(
    Math.min(monthStart.getTime() - 86_400_000, daysAgo(now, FRESH_DAYS).getTime()),
  ).toISOString();

  const products = new Map<string, Product>();
  const mine = purchases.flatMap((p) => p.lines.flatMap((line) => line.productId ?? []));
  await loadProducts(db, [...new Set([...topProducts(events, now), ...mine])], since, products);

  const categories = new Set(
    recentProductIds(purchases, now).flatMap((id) => products.get(id)?.category ?? []),
  );
  await loadProducts(db, await idsInCategories(db, [...categories]), since, products);

  return buildDashboard(events, purchases, products, now);
}
