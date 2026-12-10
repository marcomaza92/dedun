// Reads what the old calculator saved: the whole archive (an array, as kept in
// the browser and in `grocery-sessions.json`) or one exported session.
import { LIST_NAME_MAX } from "./fields";
import { localDay } from "./format";
import type { PurchaseImport } from "./model";
import { parsePurchaseLine } from "./purchase";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toText = (value: unknown) => (typeof value === "string" ? value : "");

/** A short stable fingerprint (FNV-1a), for sessions that carry no id. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

/** `null` when the session has no product that can be saved. */
function toPurchase(value: unknown, today: string): PurchaseImport | null {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null;
  const lines = value.rows
    .map((row: unknown) =>
      isRecord(row)
        ? parsePurchaseLine({
            name: toText(row.name),
            category: toText(row.category).trim().slice(0, 60),
            quantity: Number(row.quantity),
            // The calculator wrote 0 for "no price yet".
            unitPrice: Number(row.unitPrice) > 0 ? Number(row.unitPrice) : null,
          })
        : null,
    )
    .filter((line) => line !== null);
  if (lines.length === 0) return null;

  const name = toText(value.name).trim().slice(0, LIST_NAME_MAX).trim() || "Sesión importada";
  const savedAt = new Date(toText(value.savedAt));
  const saved = Number.isNaN(savedAt.getTime()) ? today : localDay(savedAt);

  return {
    key:
      toText(value.id).slice(0, 200) ||
      `sin-id-${fingerprint(JSON.stringify([name, value.savedAt, lines]))}`,
    name,
    date: saved > today ? today : saved,
    lines,
  };
}

/**
 * The sessions worth importing, newest first. `null` when the text is not an
 * archive at all; an empty array when it is one with nothing to import.
 */
export function parseArchive(raw: string, today: string): PurchaseImport[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) && !(isRecord(parsed) && Array.isArray(parsed.rows))) return null;

  const byKey = new Map<string, PurchaseImport>();
  for (const value of Array.isArray(parsed) ? parsed : [parsed]) {
    const purchase = toPurchase(value, today);
    if (purchase && !byKey.has(purchase.key)) byKey.set(purchase.key, purchase);
  }
  return [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
}
