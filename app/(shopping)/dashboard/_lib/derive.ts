import { parseSizeFromName, pricePerBaseUnit, type UnitPrice } from "@/lib/measures";
import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { localDay } from "../../lists/_lib/format";
import type {
  ActivityEvent,
  Dashboard,
  Price,
  PriceChange,
  PriceChanges,
  Product,
  Purchase,
  PurchaseLine,
  Spending,
  Tip,
} from "./model";

// PTS section 10. Pure, so every figure can be checked by hand.

/** The top five score looks back this far, and so do the savings tips. */
export const RECENT_DAYS = 90;
/** An older price says nothing about what a store charges today. */
export const FRESH_DAYS = 30;

const TOP_FIVE = 5;
const TOP_SPENDING = 3;
const POINTS = { purchased: 3, selected: 2, added: 1 } as const;

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const DAY_MS = 24 * 60 * 60 * 1000;

export const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

/** This month and the one before, as `YYYY-MM` on Córdoba's calendar. */
export function months(now: Date): { current: string; previous: string } {
  const current = localDay(now).slice(0, 7);
  const [year, month] = current.split("-").map(Number);
  const previous =
    month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  return { current, previous };
}

const monthName = (key: string) => MONTHS[Number(key.slice(5)) - 1];

const monthOf = (instant: string) => localDay(new Date(instant)).slice(0, 7);

/** Money is compared in cents, so 0.1 + 0.2 never invents a saving. */
const cents = (amount: number) => Math.round(amount * 100);

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const newestFirst = (a: Price, b: Price) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt);

/** Latest purchase first. */
const byDate = (purchases: readonly Purchase[]) =>
  [...purchases].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );

// ─── Price change of the top five ────────────────────────────────────────────

/** 3 points per purchase, 2 per time chosen, 1 per time added, over 90 days. */
export function topProducts(events: readonly ActivityEvent[], now: Date): string[] {
  const since = daysAgo(now, RECENT_DAYS).getTime();
  const scores = new Map<string, { points: number; last: number }>();
  for (const event of events) {
    const at = Date.parse(event.occurredAt);
    if (at < since) continue;
    const score = scores.get(event.productId) ?? { points: 0, last: 0 };
    score.points += POINTS[event.kind];
    score.last = Math.max(score.last, at);
    scores.set(event.productId, score);
  }
  return [...scores]
    .sort(
      ([idA, a], [idB, b]) => b.points - a.points || b.last - a.last || idA.localeCompare(idB),
    )
    .slice(0, TOP_FIVE)
    .map(([id]) => id);
}

/** Where the user last bought each product. */
function lastStores(purchases: readonly Purchase[]): Map<string, StoreId> {
  const stores = new Map<string, StoreId>();
  for (const purchase of byDate(purchases)) {
    if (!purchase.store) continue;
    for (const line of purchase.lines) {
      if (line.productId && !stores.has(line.productId)) {
        stores.set(line.productId, purchase.store);
      }
    }
  }
  return stores;
}

/**
 * The latest price this month against the last price of the previous month, in
 * the same store: where the user last bought it, else where it is cheaper now.
 * A top product without both prices is left out.
 */
export function priceChanges(
  events: readonly ActivityEvent[],
  purchases: readonly Purchase[],
  products: ReadonlyMap<string, Product>,
  now: Date,
): PriceChanges {
  const { current, previous } = months(now);
  const bought = lastStores(purchases);

  const rows = topProducts(events, now).flatMap((id): PriceChange[] => {
    const product = products.get(id);
    if (!product) return [];
    const prices = [...product.prices].sort(newestFirst);
    const comparable = STORE_IDS.flatMap((store) => {
      const own = prices.filter((p) => p.store === store);
      const latest = own.find((p) => monthOf(p.fetchedAt) === current);
      const before = own.find((p) => monthOf(p.fetchedAt) === previous);
      // A price per kilogram and a price per pack are not the same thing.
      if (!latest || !before || latest.soldByWeight !== before.soldByWeight) return [];
      return [{ productId: id, name: product.name, store, before: before.price, now: latest.price }];
    });
    const row =
      comparable.find((c) => c.store === bought.get(id)) ??
      comparable.sort((a, b) => a.now - b.now)[0];
    return row ? [row] : [];
  });

  return { month: monthName(current), previousMonth: monthName(previous), rows };
}

// ─── Most expensive ──────────────────────────────────────────────────────────

type Priced = PurchaseLine & { unitPrice: number };

const isPriced = (line: PurchaseLine): line is Priced => line.unitPrice !== null;

const hasPrices = (purchases: readonly Purchase[]) =>
  purchases.some((purchase) => purchase.lines.some(isPriced));

function perKilogram(line: Priced, product: Product | undefined): number | null {
  const content = product?.content;
  if (content) return content.unit === "g" ? (line.unitPrice / content.amount) * 1000 : null;
  const size = parseSizeFromName(line.name);
  const unit = pricePerBaseUnit(line.unitPrice, size);
  return unit?.per === "kg" ? unit.price : null;
}

/** Top products and categories by total spend, and products by price per kilo. */
export function spending(
  purchases: readonly Purchase[],
  products: ReadonlyMap<string, Product>,
): Spending | null {
  if (!hasPrices(purchases)) return null;

  const byProduct = new Map<string, { name: string; total: number; perKilo: number | null }>();
  const byCategory = new Map<string, { name: string; total: number }>();

  // Latest first, so the first line seen gives the name and the price per kilo.
  for (const line of byDate(purchases).flatMap((p) => p.lines).filter(isPriced)) {
    const product = line.productId ? products.get(line.productId) : undefined;
    const amount = line.quantity * line.unitPrice;

    const key = line.productId ?? `name:${fold(line.name)}`;
    const entry = byProduct.get(key) ?? {
      name: product?.name ?? line.name,
      total: 0,
      perKilo: perKilogram(line, product),
    };
    entry.total += amount;
    byProduct.set(key, entry);

    const label = line.category?.trim() || product?.category?.trim() || "Sin categoría";
    const category = byCategory.get(fold(label)) ?? { name: label, total: 0 };
    category.total += amount;
    byCategory.set(fold(label), category);
  }

  const biggest = <T extends { name: string }>(list: T[], value: (item: T) => number) =>
    list
      .sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name, "es"))
      .slice(0, TOP_SPENDING);
  const all = [...byProduct].map(([key, entry]) => ({ key, ...entry }));
  const categories = biggest([...byCategory.values()], (c) => c.total);
  const max = categories[0]?.total || 1;

  return {
    products: biggest([...all], (p) => p.total).map(({ key, name, total }) => ({
      key,
      name,
      total: cents(total) / 100,
    })),
    categories: categories.map(({ name, total }) => ({
      name,
      total: cents(total) / 100,
      share: total / max,
    })),
    perKilo: biggest(
      all.filter((p) => p.perKilo !== null),
      (p) => p.perKilo!,
    ).map(({ key, name, perKilo }) => ({ key, name, price: perKilo! })),
  };
}

// ─── Cheaper next time ───────────────────────────────────────────────────────

/** What each store charges now: its latest fresh price, if it has stock. */
export function currentPrices(product: Product, now: Date): Map<StoreId, Price> {
  const since = daysAgo(now, FRESH_DAYS).getTime();
  const prices = new Map<StoreId, Price>();
  for (const price of [...product.prices].sort(newestFirst)) {
    if (!prices.has(price.store) && Date.parse(price.fetchedAt) >= since) {
      prices.set(price.store, price);
    }
  }
  for (const [store, price] of prices) if (price.inStock === false) prices.delete(store);
  return prices;
}

function unitPriceOf(product: Product, price: Price): UnitPrice | null {
  // The shelf price already is per kilogram.
  if (price.soldByWeight) return { price: price.price, per: "kg" };
  if (!product.content) return null;
  return pricePerBaseUnit(price.price, {
    status: "known",
    packCount: 1,
    each: product.content,
    total: product.content,
    source: "structured",
    soldByWeight: false,
  });
}

const cheapestOf = (prices: Iterable<Price>) => [...prices].sort((a, b) => a.price - b.price)[0];

/** The best of several tips of one kind. */
function best<T>(found: { tip: T; weight: number }[]): T[] {
  const top = found.sort((a, b) => b.weight - a.weight)[0];
  return top ? [top.tip] : [];
}

/** Buying each product of the last purchase where it is cheaper. */
function splitTip(
  last: Purchase,
  products: ReadonlyMap<string, Product>,
  now: Date,
): Tip[] {
  const totals = new Map<StoreId, number>(STORE_IDS.map((store) => [store, 0]));
  let combined = 0;
  for (const line of last.lines) {
    const product = line.productId ? products.get(line.productId) : undefined;
    if (!product) continue;
    const prices = currentPrices(product, now);
    // Only what both stores sell can be compared fairly.
    if (!STORE_IDS.every((store) => prices.has(store))) continue;
    // A price per kilogram and a price per pack are not the same thing.
    if (new Set([...prices.values()].map((price) => price.soldByWeight)).size > 1) continue;
    for (const store of STORE_IDS) {
      totals.set(store, totals.get(store)! + prices.get(store)!.price * line.quantity);
    }
    combined += cheapestOf(prices.values()).price * line.quantity;
  }
  const saving = cents(Math.min(...totals.values())) - cents(combined);
  return saving > 0 ? [{ kind: "split", saving: saving / 100 }] : [];
}

/** The other store sells it for less than the one where it was bought. */
function storeTip(
  bought: readonly Product[],
  stores: ReadonlyMap<string, StoreId>,
  now: Date,
): Tip[] {
  return best(
    bought.flatMap((product) => {
      const prices = currentPrices(product, now);
      const usualStore = stores.get(product.id);
      const usual = usualStore && prices.get(usualStore);
      const cheaper = cheapestOf(prices.values());
      if (!usual || !cheaper || usual.soldByWeight !== cheaper.soldByWeight) return [];
      const saving = (cents(usual.price) - cents(cheaper.price)) / 100;
      if (saving <= 0) return [];
      const tip: Tip = {
        kind: "store",
        name: product.name,
        cheaper: { store: cheaper.store, price: cheaper.price },
        usual: { store: usual.store, price: usual.price },
        saving,
      };
      return [{ tip, weight: saving }];
    }),
  );
}

type Rated = { product: Product; unit: UnitPrice };

/** Price per unit where the user buys it, else in the cheaper store. */
function rate(product: Product, now: Date, store?: StoreId): Rated | null {
  const prices = currentPrices(product, now);
  const price = (store && prices.get(store)) || cheapestOf(prices.values());
  const unit = price && unitPriceOf(product, price);
  return unit ? { product, unit } : null;
}

/** Products of the same category with a lower unit price than one the user buys. */
function alternatives(
  bought: readonly Product[],
  stores: ReadonlyMap<string, StoreId>,
  products: ReadonlyMap<string, Product>,
  now: Date,
) {
  const catalog = [...products.values()].flatMap((product) => rate(product, now) ?? []);
  return bought.flatMap((product) => {
    const own = rate(product, now, stores.get(product.id));
    if (!own || !product.category || !product.brand) return [];
    const category = fold(product.category);
    return catalog
      .filter(
        (other) =>
          other.product.category !== null &&
          fold(other.product.category) === category &&
          other.unit.per === own.unit.per &&
          cents(other.unit.price) < cents(own.unit.price),
      )
      .map((other) => ({
        own,
        other,
        saving: (cents(own.unit.price) - cents(other.unit.price)) / 100,
        // A share, so an expensive category does not always win.
        weight: 1 - other.unit.price / own.unit.price,
      }));
  });
}

/**
 * At most one tip of each kind, the one that saves most: splitting the shop,
 * another store, another brand, a larger size.
 */
export function savingTips(
  purchases: readonly Purchase[],
  products: ReadonlyMap<string, Product>,
  now: Date,
): Tip[] | null {
  if (!hasPrices(purchases)) return null;
  const since = localDay(daysAgo(now, RECENT_DAYS));
  const recent = byDate(purchases).filter((purchase) => purchase.date >= since);
  const stores = lastStores(recent);
  const bought = recentProductIds(purchases, now).flatMap((id) => products.get(id) ?? []);
  const found = alternatives(bought, stores, products, now);

  const brand = best(
    found.flatMap(({ own, other, saving, weight }) => {
      const mine = own.product.brand!;
      const theirs = other.product.brand;
      if (!theirs || fold(theirs) === fold(mine)) return [];
      const tip: Tip = {
        kind: "brand",
        category: own.product.category!,
        name: other.product.name,
        unitPrice: other.unit,
        than: { price: own.unit.price, brand: mine },
        saving,
      };
      return [{ tip, weight }];
    }),
  );

  const size = best(
    found.flatMap(({ own, other, saving, weight }) => {
      const small = own.product.content;
      const large = other.product.content;
      if (!small || !large || large.unit !== small.unit || large.amount <= small.amount) return [];
      if (!other.product.brand || fold(other.product.brand) !== fold(own.product.brand!)) return [];
      const tip: Tip = {
        kind: "size",
        name: other.product.name,
        unitPrice: other.unit,
        than: { price: own.unit.price, size: small },
        saving,
      };
      return [{ tip, weight }];
    }),
  );

  const last = byDate(purchases)[0];
  const split = recent.includes(last) ? splitTip(last, products, now) : [];
  return [...split, ...storeTip(bought, stores, now), ...brand, ...size];
}

/** Products bought recently: the ones the tips are about. */
export function recentProductIds(purchases: readonly Purchase[], now: Date): string[] {
  const since = localDay(daysAgo(now, RECENT_DAYS));
  return [
    ...new Set(
      purchases
        .filter((purchase) => purchase.date >= since)
        .flatMap((purchase) => purchase.lines.flatMap((line) => line.productId ?? [])),
    ),
  ];
}

export function buildDashboard(
  events: readonly ActivityEvent[],
  purchases: readonly Purchase[],
  products: ReadonlyMap<string, Product>,
  now: Date,
): Dashboard {
  return {
    priceChanges: priceChanges(events, purchases, products, now),
    spending: spending(purchases, products),
    tips: savingTips(purchases, products, now),
  };
}
