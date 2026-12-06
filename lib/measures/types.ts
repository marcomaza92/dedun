/** Base units every size is reduced to. Comparisons use price per kg, litre, unit or metre. */
export type BaseUnit = "g" | "ml" | "unit" | "m";

export type Quantity = { amount: number; unit: BaseUnit };

export type SizeSource = "name" | "structured";

export type UnknownReason = "no-size" | "ambiguous" | "invalid";

/**
 * What a product contains.
 *
 * - `packCount`: how many items are sold together (1 for a single item, 3 for
 *   "x3", 30 for a maple of eggs). Quantity 1 always costs one product.
 * - `each`: content of one item. `total`: `each` times `packCount`.
 */
export type ProductSize =
  | {
      status: "known";
      packCount: number;
      each: Quantity;
      total: Quantity;
      source: SizeSource;
      /** Sold by weight ("x kg"): the shelf price is per kilogram. */
      soldByWeight: boolean;
    }
  | { status: "unknown"; reason: UnknownReason };

export type MeasureKind = "fixed" | "container";

/** What a user types when defining a measure. */
export type MeasureDraft = {
  name: string;
  kind: MeasureKind;
  /** Fixed measures only: how much one unit holds. */
  amount: number | null;
  /** Fixed measures only. */
  baseUnit: BaseUnit | null;
};

export type Measure = MeasureDraft & {
  id: string;
  /** `null` marks a built-in measure. */
  ownerId: string | null;
};
