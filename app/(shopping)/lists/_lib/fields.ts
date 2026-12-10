import type { ItemFields } from "./model";

export const ITEM_NAME_MAX = 200;
export const LIST_NAME_MAX = 100;
export const PERSON_NAME_MAX = 60;
const CATEGORY_MAX = 60;
// numeric(10,3) and numeric(12,2) in the database.
const QUANTITY_MAX = 9_999_999;
const PRICE_MAX = 9_999_999_999;

export const CATEGORIES = [
  "Almacén",
  "Frescos",
  "Lácteos",
  "Carnes",
  "Verdulería",
  "Panadería",
  "Bebidas",
  "Congelados",
  "Limpieza",
  "Higiene",
  "Otros",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isId = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

export const isVersion = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0;

/** Trimmed text, or null when empty or longer than `max`. */
export function cleanName(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && name.length <= max ? name : null;
}

const round = (value: number, decimals: number) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

/**
 * Checks what the browser sent against the limits of the database, and rounds
 * numbers the way the database will. `null` when it cannot be saved.
 */
export function parseItemFields(input: unknown): ItemFields | null {
  if (typeof input !== "object" || input === null) return null;
  const { name, category, quantity, unitPrice, measureId, split } = input as Record<
    string,
    unknown
  >;

  const cleanedName = cleanName(name, ITEM_NAME_MAX);
  if (!cleanedName) return null;
  if (typeof category !== "string" || category.trim().length > CATEGORY_MAX) return null;
  if (typeof quantity !== "number" || !(round(quantity, 3) > 0) || quantity > QUANTITY_MAX) {
    return null;
  }
  if (
    unitPrice !== null &&
    (typeof unitPrice !== "number" || !(unitPrice >= 0) || unitPrice > PRICE_MAX)
  ) {
    return null;
  }
  if (measureId !== null && !isId(measureId)) return null;
  if (typeof split !== "object" || split === null || Array.isArray(split)) return null;

  const shares: Record<string, number> = {};
  for (const [personId, share] of Object.entries(split)) {
    if (!isId(personId) || typeof share !== "number" || !(share >= 0) || share > QUANTITY_MAX) {
      return null;
    }
    if (round(share, 3) > 0) shares[personId] = round(share, 3);
  }

  return {
    name: cleanedName,
    category: category.trim(),
    quantity: round(quantity, 3),
    unitPrice: unitPrice === null ? null : round(unitPrice as number, 2),
    measureId,
    split: shares,
  };
}

/**
 * Reads a price typed the Argentine way ("$ 2.480,50"), also accepting
 * "2480.50". Empty means no price; `undefined` means it is not a price.
 */
export function parsePrice(text: string): number | null | undefined {
  let value = text.replace(/[$\s]/g, "");
  if (!value) return null;
  if (value.includes(",")) value = value.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, "");
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : undefined;
}

// ─── Conflicts ───────────────────────────────────────────────────────────────

export type FieldKey = keyof ItemFields;

const FIELD_KEYS: FieldKey[] = [
  "name",
  "quantity",
  "measureId",
  "unitPrice",
  "category",
  "split",
];

const sameSplit = (a: Record<string, number>, b: Record<string, number>) =>
  Object.keys({ ...a, ...b }).every((id) => (a[id] ?? 0) === (b[id] ?? 0));

/** The fields the user actually changed, compared with what they started from. */
export function changedFields(base: ItemFields, mine: ItemFields): FieldKey[] {
  return FIELD_KEYS.filter((key) =>
    key === "split" ? !sameSplit(base.split, mine.split) : base[key] !== mine[key],
  );
}

/**
 * "Save my change anyway": only what the user touched goes on top of what is
 * stored, so the other device's changes to other fields survive.
 */
export function applyMyChanges(
  stored: ItemFields,
  base: ItemFields,
  mine: ItemFields,
): ItemFields {
  const mineOnly = Object.fromEntries(changedFields(base, mine).map((key) => [key, mine[key]]));
  const { name, category, quantity, unitPrice, measureId, split } = { ...stored, ...mineOnly };
  return { name, category, quantity, unitPrice, measureId, split };
}
