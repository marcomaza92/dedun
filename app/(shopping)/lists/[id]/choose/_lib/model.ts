import type { BaseUnit, MeasureKind } from "@/lib/measures";
import type { StoreId } from "@/lib/stores/types";

// Plain data shared by the server (repository, actions) and the choice screen.

export type MatchStatus = "matched" | "needs_choice" | "not_found" | "skipped";

export type ItemMeasure = {
  name: string;
  kind: MeasureKind;
  /** Fixed measures only. */
  amount: number | null;
  baseUnit: BaseUnit | null;
};

export type ChoiceItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  version: number;
  matchStatus: MatchStatus;
  measure: ItemMeasure | null;
  /** What the chosen product costs in each store that sells it. */
  prices: StorePrices;
  /** When each of those prices was seen in the store. */
  pricedAt?: PriceDates;
  /** Some of those prices are from before today. */
  outdated: boolean;
};

/** A store without an entry does not sell the product, as far as we know. */
export type StorePrices = Partial<Record<StoreId, number>>;

/** ISO timestamps. */
export type PriceDates = Partial<Record<StoreId, string>>;

/** Which store product was picked. The server reads the rest from the store. */
export type ProductRef = {
  store: StoreId;
  storeProductId: string;
  barcode: string | null;
  /** The search that showed it. */
  query: string;
};

export type RememberResult =
  | {
      status: "remembered";
      prices: StorePrices;
      pricedAt: PriceDates;
      /** Stores whose price for this product has not been synced yet. */
      unsynced: StoreId[];
    }
  | { status: "failed" };

export type RefreshResult =
  /** `failed`: known products no store could price right now. */
  { status: "done"; failed: number } | { status: "failed" };

/** One line of the user's purchase history, as far as ranking needs it. */
export type BoughtLine = { name: string; barcode: string | null };

export type ChoiceData = {
  items: ChoiceItem[];
  bought: BoughtLine[];
};

export type MatchResult =
  | { status: "saved"; version: number }
  /** The product changed or was removed somewhere else. Nothing was written. */
  | { status: "conflict" }
  | { status: "failed" };
