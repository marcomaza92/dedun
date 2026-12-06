import type { BaseUnit, Measure, MeasureDraft, MeasureKind } from "./types";

/** Built-in measures. The owner is `null`; users add their own on top. */
export const BUILT_IN_MEASURES: readonly Measure[] = [
  { id: "builtin:maple", ownerId: null, name: "maple", kind: "fixed", amount: 30, baseUnit: "unit" },
  { id: "builtin:docena", ownerId: null, name: "docena", kind: "fixed", amount: 12, baseUnit: "unit" },
  { id: "builtin:paquete", ownerId: null, name: "paquete", kind: "container", amount: null, baseUnit: null },
  { id: "builtin:botella", ownerId: null, name: "botella", kind: "container", amount: null, baseUnit: null },
  { id: "builtin:pack", ownerId: null, name: "pack", kind: "container", amount: null, baseUnit: null },
];

export type MeasureErrorCode =
  | "name-required"
  | "name-too-long"
  | "name-taken"
  | "kind-invalid"
  | "amount-invalid"
  | "base-unit-invalid";

/** Interface copy (Spanish, Argentina). */
export const MEASURE_ERROR_MESSAGES: Record<MeasureErrorCode, string> = {
  "name-required": "Poné un nombre para la medida.",
  "name-too-long": "El nombre puede tener hasta 40 caracteres.",
  "name-taken": "Ya tenés una medida con ese nombre.",
  "kind-invalid": "Elegí si la medida es fija o un envase.",
  "amount-invalid": "La cantidad tiene que ser un número mayor a cero.",
  "base-unit-invalid": "Elegí la unidad de la medida.",
};

export const MEASURE_NAME_MAX = 40;

const BASE_UNITS: readonly BaseUnit[] = ["g", "ml", "unit", "m"];
const KINDS: readonly MeasureKind[] = ["fixed", "container"];

export type MeasureInput = {
  name: string;
  kind: string;
  amount?: number | string | null;
  baseUnit?: string | null;
};

export type MeasureValidation =
  | { ok: true; draft: MeasureDraft }
  | { ok: false; errors: MeasureErrorCode[] };

/** Case, accent and spacing independent key used to compare names. */
export function measureNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Checks a measure a user wants to add or edit.
 *
 * `existing` is every measure visible to the user (built-ins and their own).
 * Pass `editingId` to let a measure keep its own name while being edited.
 * A container takes whatever the chosen product holds, so it stores no amount.
 */
export function validateMeasure(
  input: MeasureInput,
  existing: readonly Measure[],
  editingId?: string,
): MeasureValidation {
  const errors: MeasureErrorCode[] = [];

  const name = input.name.replace(/\s+/g, " ").trim();
  if (!name) errors.push("name-required");
  else if (name.length > MEASURE_NAME_MAX) errors.push("name-too-long");
  else if (
    existing.some((m) => m.id !== editingId && measureNameKey(m.name) === measureNameKey(name))
  ) {
    errors.push("name-taken");
  }

  const kind = KINDS.find((k) => k === input.kind);
  if (!kind) errors.push("kind-invalid");

  let amount: number | null = null;
  let baseUnit: BaseUnit | null = null;
  if (kind === "fixed") {
    const rawAmount =
      typeof input.amount === "string"
        ? Number(input.amount.trim().replace(",", "."))
        : input.amount;
    if (
      typeof rawAmount !== "number" ||
      !Number.isFinite(rawAmount) ||
      rawAmount <= 0 ||
      (typeof input.amount === "string" && input.amount.trim() === "")
    ) {
      errors.push("amount-invalid");
    } else {
      amount = rawAmount;
    }
    baseUnit = BASE_UNITS.find((u) => u === input.baseUnit) ?? null;
    if (!baseUnit) errors.push("base-unit-invalid");
  }

  if (errors.length > 0 || !kind) return { ok: false, errors };
  return { ok: true, draft: { name, kind, amount, baseUnit } };
}
