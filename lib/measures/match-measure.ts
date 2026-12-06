import type { Measure, ProductSize, Quantity } from "./types";

export type SizedCandidate = { size: ProductSize };

export type MeasureMatch<T extends SizedCandidate> =
  /** Products whose content is exactly what the measure holds, or any known size for a container. */
  | { kind: "exact"; matches: T[] }
  /** No exact size. The user picks one of the nearest; nothing is converted. */
  | { kind: "nearest"; options: T[] }
  | { kind: "none" };

const EPSILON = 1e-9;

function sameQuantity(a: Quantity, b: Quantity): boolean {
  return a.unit === b.unit && Math.abs(a.amount - b.amount) < EPSILON;
}

/**
 * Finds the products that fit a measure.
 *
 * - Container (package, bottle, pack): one unit is whatever the product
 *   contains, so every product with a known size fits.
 * - Fixed (maple = 30 eggs): only products with exactly that content fit. When
 *   there are none, the nearest sizes in the same unit are offered (closest
 *   first, smaller before larger on a tie) and the user chooses. Sizes are
 *   never converted silently: 12 eggs is not "0.4 maple".
 *
 * Products with an unknown size never match: they stay out of rankings.
 */
export function matchMeasure<T extends SizedCandidate>(
  measure: Measure,
  candidates: readonly T[],
  nearestLimit = 3,
): MeasureMatch<T> {
  const known = candidates.filter(
    (c): c is T & { size: Extract<ProductSize, { status: "known" }> } =>
      c.size.status === "known",
  );

  if (measure.kind === "container") {
    return known.length > 0 ? { kind: "exact", matches: known } : { kind: "none" };
  }

  if (measure.amount === null || measure.baseUnit === null) return { kind: "none" };
  const wanted: Quantity = { amount: measure.amount, unit: measure.baseUnit };

  const exact = known.filter((c) => sameQuantity(c.size.total, wanted));
  if (exact.length > 0) return { kind: "exact", matches: exact };

  const sameUnit = known.filter((c) => c.size.total.unit === wanted.unit);
  const distance = (c: (typeof known)[number]) =>
    Math.abs(Math.log(c.size.total.amount / wanted.amount));
  const options = [...sameUnit]
    .sort(
      (a, b) =>
        distance(a) - distance(b) || a.size.total.amount - b.size.total.amount,
    )
    .slice(0, nearestLimit);
  return options.length > 0 ? { kind: "nearest", options } : { kind: "none" };
}
