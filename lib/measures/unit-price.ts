import type { BaseUnit, ProductSize } from "./types";

/** Unit a price is compared in: per kg, litre, unit or metre. */
export type ComparisonUnit = "kg" | "l" | "unit" | "m";

const COMPARISON: Record<BaseUnit, { per: ComparisonUnit; factor: number }> = {
  g: { per: "kg", factor: 1000 },
  ml: { per: "l", factor: 1000 },
  unit: { per: "unit", factor: 1 },
  m: { per: "m", factor: 1 },
};

export type UnitPrice = { price: number; per: ComparisonUnit };

/**
 * Price per kg, litre, unit or metre. `null` for an unknown size: it is left
 * out of per-unit rankings instead of being guessed.
 */
export function pricePerBaseUnit(
  price: number,
  size: ProductSize,
): UnitPrice | null {
  if (size.status !== "known" || !(price >= 0)) return null;
  const { per, factor } = COMPARISON[size.total.unit];
  return { price: (price / size.total.amount) * factor, per };
}

/**
 * Price of one item inside a pack ("price per soap" for an x3 pack). The pack
 * itself is what quantity counts. `null` for an unknown size.
 */
export function pricePerItem(price: number, size: ProductSize): number | null {
  if (size.status !== "known" || !(price >= 0)) return null;
  return price / size.packCount;
}

/** Quantity counts purchase units: 1 "x3 soap pack" costs one pack. */
export function linePrice(price: number, quantity: number): number {
  return price * quantity;
}
