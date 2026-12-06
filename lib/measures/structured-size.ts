import { parseSizeFromName } from "./parse-size";
import type { BaseUnit, ProductSize } from "./types";

/**
 * Dino's structured size fields. `contenidoTotal` is in the major unit (kg,
 * litres, metres, items) rounded to two decimals, and `rangocapacidad` is the
 * only hint of which unit it is in, e.g. "De 251 a 500 Gr.".
 */
export type StructuredSize = {
  contenidoTotal: string | number | null | undefined;
  rangocapacidad: string | null | undefined;
};

function unitClass(range: string): { unit: BaseUnit; factor: number } | null {
  const text = range.toLowerCase();
  if (/\bmts?\b/.test(text)) return { unit: "m", factor: 1 };
  if (/\bun\b/.test(text)) return { unit: "unit", factor: 1 };
  const weight = /\b(gr?|kg)\b/.test(text);
  const volume = /\b(cc|ml|lts?)\b/.test(text);
  if (weight && !volume) return { unit: "g", factor: 1000 };
  if (volume && !weight) return { unit: "ml", factor: 1000 };
  return null;
}

export function parseStructuredSize(
  structured: StructuredSize,
): ProductSize {
  const raw = Number(structured.contenidoTotal);
  const cls = structured.rangocapacidad ? unitClass(structured.rangocapacidad) : null;
  if (!cls || !Number.isFinite(raw) || raw <= 0) {
    return { status: "unknown", reason: "no-size" };
  }
  const amount = Math.round(raw * cls.factor * 1e6) / 1e6;
  const quantity = { amount, unit: cls.unit };
  return {
    status: "known",
    packCount: 1,
    each: quantity,
    total: quantity,
    source: "structured",
    soldByWeight: false,
  };
}

/**
 * The name is read first. Dino's structured value is rounded to two decimals
 * (a 125 g soap is 0.13 kg) and wrong on some multipacks (`X3 90 GR` is 0.9),
 * so it only fills in when the name has no readable size (`X200`).
 */
export function resolveProductSize(input: {
  name: string;
  structured?: StructuredSize | null;
}): ProductSize {
  const fromName = parseSizeFromName(input.name);
  if (fromName.status === "known" || !input.structured) return fromName;
  const fromStructured = parseStructuredSize(input.structured);
  return fromStructured.status === "known" ? fromStructured : fromName;
}
