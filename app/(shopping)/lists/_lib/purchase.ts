// What goes into a purchase: shared by the screens and the server actions.
import { cleanName, ITEM_NAME_MAX, LIST_NAME_MAX, parseItemFields } from "./fields";
import type { NewPurchaseLine, PurchaseImport, Store } from "./model";

export const STORE_OPTIONS: { value: Store | null; label: string }[] = [
  { value: "dino", label: "Dino" },
  { value: "carrefour", label: "Carrefour" },
  { value: null, label: "Otro" },
];

export const MAX_PURCHASE_LINES = 500;
const IMPORT_KEY_MAX = 200;
const EARLIEST_DATE = "2000-01-01";

export const isStore = (value: unknown): value is Store | null =>
  STORE_OPTIONS.some((option) => option.value === value);

/** A real calendar day, `YYYY-MM-DD`, not after `today`. */
export function isPurchaseDate(value: unknown, today: string): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(`${value}T00:00:00Z`);
  // "2026-02-30" parses, but rolls over to March.
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== value) {
    return false;
  }
  return value >= EARLIEST_DATE && value <= today;
}

/** A line the database will accept, or `null`. */
export function parsePurchaseLine(input: unknown): NewPurchaseLine | null {
  if (typeof input !== "object" || input === null) return null;
  const { name, category, quantity, unitPrice } = input as Record<string, unknown>;
  const fields = parseItemFields({
    name: typeof name === "string" ? name.trim().slice(0, ITEM_NAME_MAX) : name,
    category,
    quantity,
    unitPrice,
    measureId: null,
    split: {},
  });
  return (
    fields && {
      name: fields.name,
      category: fields.category,
      quantity: fields.quantity,
      unitPrice: fields.unitPrice,
    }
  );
}

/** Checks a session the browser wants imported. */
export function parsePurchaseImport(input: unknown, today: string): PurchaseImport | null {
  if (typeof input !== "object" || input === null) return null;
  const { key, name, date, lines } = input as Record<string, unknown>;
  const cleaned = cleanName(name, LIST_NAME_MAX);
  if (!cleaned || typeof key !== "string" || !key || key.length > IMPORT_KEY_MAX) return null;
  if (!isPurchaseDate(date, today)) return null;
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_PURCHASE_LINES) return null;
  const parsed = lines.map(parsePurchaseLine);
  if (!parsed.every((line) => line !== null)) return null;
  return { key, name: cleaned, date, lines: parsed };
}
