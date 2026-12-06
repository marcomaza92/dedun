// Store payloads are `unknown` until proven otherwise. These helpers read a
// field and give back `undefined` instead of throwing, so one odd product
// never takes down a whole search.

export type Json = Record<string, unknown>;

export function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** Accepts numbers and numeric strings such as "2690.000000". */
export function num(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** Endeca wraps every attribute in a one-element array. */
export function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Barcodes go into URLs, so only digits are allowed. */
export function isBarcode(value: string): boolean {
  return /^\d{8,14}$/.test(value);
}

export function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(Math.max(Math.floor(limit), 1), max);
}
