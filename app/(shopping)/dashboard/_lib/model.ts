import type { ActivityKind } from "@/lib/activity/record";
import type { Quantity, UnitPrice } from "@/lib/measures";
import type { StoreId } from "@/lib/stores/types";

// ─── What the figures are computed from ──────────────────────────────────────

/** A dated price of a product in one store. */
export type Price = {
  store: StoreId;
  /** Per kilogram when `soldByWeight`. */
  price: number;
  fetchedAt: string;
  soldByWeight: boolean;
  inStock: boolean | null;
};

export type Product = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  content: Quantity | null;
  prices: Price[];
};

export type ActivityEvent = { productId: string; kind: ActivityKind; occurredAt: string };

export type PurchaseLine = {
  productId: string | null;
  name: string;
  category: string | null;
  quantity: number;
  /** What one unit of `quantity` is. `null` when none was recorded. */
  measureId: string | null;
  /** `null` when bought without a known price: left out of every figure. */
  unitPrice: number | null;
};

export type Purchase = {
  store: StoreId | null;
  /** `YYYY-MM-DD` */
  date: string;
  createdAt: string;
  lines: PurchaseLine[];
};

// ─── What the screen shows ───────────────────────────────────────────────────

export type PriceChange = {
  productId: string;
  name: string;
  store: StoreId;
  before: number;
  now: number;
};

export type PriceChanges = {
  /** Months in Spanish, lower case: "diciembre". */
  month: string;
  previousMonth: string;
  /** Empty when no product has prices in both months. */
  rows: PriceChange[];
};

export type Spending = {
  products: { key: string; name: string; total: number }[];
  /** `share` is the part of the biggest category, from 0 to 1. */
  categories: { name: string; total: number; share: number }[];
  /** Price per kilogram, the last time each product was bought. */
  perKilo: { key: string; name: string; price: number }[];
};

export type Tip =
  | { kind: "split"; saving: number }
  | {
      kind: "store";
      name: string;
      cheaper: { store: StoreId; price: number };
      usual: { store: StoreId; price: number };
      saving: number;
    }
  | {
      kind: "brand";
      category: string;
      name: string;
      unitPrice: UnitPrice;
      than: { price: number; brand: string };
      saving: number;
    }
  | {
      kind: "size";
      name: string;
      unitPrice: UnitPrice;
      than: { price: number; size: Quantity };
      saving: number;
    };

export type Dashboard = {
  priceChanges: PriceChanges;
  /** `null` when no purchase has a price. */
  spending: Spending | null;
  /** `null` when no purchase has a price; empty when nothing is cheaper. */
  tips: Tip[] | null;
};
