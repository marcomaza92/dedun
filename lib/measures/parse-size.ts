import type { BaseUnit, ProductSize, Quantity } from "./types";

/**
 * Reads a product's content from its name, as written by Dino and Carrefour:
 * `X 500 GR.`, `1,75 lts`, `30 uni`, `x3 90 gr`, `4 x 30 mts`, `X 1.500 CC.`.
 *
 * Anything that cannot be read with confidence is "unknown" rather than guessed.
 */

type MeasureUnit = { unit: Exclude<BaseUnit, "unit">; factor: number; big: boolean };

const MEASURE_UNITS: Record<string, MeasureUnit> = {
  g: { unit: "g", factor: 1, big: false },
  gr: { unit: "g", factor: 1, big: false },
  grs: { unit: "g", factor: 1, big: false },
  gramo: { unit: "g", factor: 1, big: false },
  gramos: { unit: "g", factor: 1, big: false },
  kg: { unit: "g", factor: 1000, big: true },
  kgs: { unit: "g", factor: 1000, big: true },
  kilo: { unit: "g", factor: 1000, big: true },
  kilos: { unit: "g", factor: 1000, big: true },
  kilogramo: { unit: "g", factor: 1000, big: true },
  kilogramos: { unit: "g", factor: 1000, big: true },
  ml: { unit: "ml", factor: 1, big: false },
  cc: { unit: "ml", factor: 1, big: false },
  cm3: { unit: "ml", factor: 1, big: false },
  l: { unit: "ml", factor: 1000, big: true },
  lt: { unit: "ml", factor: 1000, big: true },
  lts: { unit: "ml", factor: 1000, big: true },
  litro: { unit: "ml", factor: 1000, big: true },
  litros: { unit: "ml", factor: 1000, big: true },
  m: { unit: "m", factor: 1, big: false },
  mt: { unit: "m", factor: 1, big: false },
  mts: { unit: "m", factor: 1, big: false },
  metro: { unit: "m", factor: 1, big: false },
  metros: { unit: "m", factor: 1, big: false },
};

const MEASURE_UNIT_RE = Object.keys(MEASURE_UNITS)
  .sort((a, b) => b.length - a.length)
  .join("|");

/** Words that count items: `30 uni`, `12 u.`, `6 latas`. */
const COUNT_WORD_RE =
  "unidades|unidad|unids|unid|und|uni|un|u|latas?|botellas?|sobres?|rollos?|saquitos?|bolsitas?";

/** Largest bare `xN` read as a pack count. Larger bare numbers (`X400`) have no unit and stay unknown. */
const MAX_BARE_PACK = 60;
const MAX_PACK = 999;

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const END = String.raw`(?![a-z0-9])`;

const MEASURE_G = new RegExp(String.raw`(?<![\d.,])${NUM}\s*(${MEASURE_UNIT_RE})${END}`, "g");
// `4 x 30 mts`, `4 u. x 80 m.`, `12x30mt`. A leading zero (`harina 000 x 1 kg`) is not a count.
const MULTIPLIED = new RegExp(
  String.raw`(?<![\d.,])([1-9]\d{0,2})\s*(?:(?:${COUNT_WORD_RE})\.?\s*)?x\s*${NUM}\s*(${MEASURE_UNIT_RE})${END}`,
);
// `x12 30 mts`, `x3 90 gr`
const PACK_THEN_MEASURE = new RegExp(
  String.raw`\bx\s*(\d{1,3})\s+${NUM}\s*(${MEASURE_UNIT_RE})${END}`,
);
// `x6 8 uni`: a pack of 6 holding 8, or 6 packs of 8? Never guessed.
const PACK_THEN_COUNT = new RegExp(
  String.raw`\bx\s*\d{1,3}\s+\d{1,3}\s*(?:${COUNT_WORD_RE})${END}`,
);
const BY_WEIGHT = /\bx\s*(?:kg|kgs|kilo|kilos)\.?\s*$/;
const BY_UNIT = /\bx\s*(?:uni|unidad|un|u)\.?\s*$/;
/** An Argentine maple is 30 eggs. */
const MAPLE = /\bmaple\b/;
const MAPLE_SIZE = 30;
const COUNT_WITH_WORD_G = new RegExp(
  String.raw`(?<![\d.,])(\d{1,3})\s*(?:${COUNT_WORD_RE})${END}`,
  "g",
);
const PACK_PHRASE_G = /\bpack\s*(?:de|x)?\s*(\d{1,3})(?![\d.,a-z])/g;
// `x 4 un.`, `x3`. A bare number followed by a word or digit (`x 60 cm`, `x 55 x 20`) is a dimension.
const X_COUNT_G = new RegExp(
  String.raw`\bx\s*(\d{1,3})(?:\s*(?:${COUNT_WORD_RE})${END}|(?!\s*[a-z0-9]))`,
  "g",
);

function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/×/g, "x")
    .replace(/\bm\.\s*l\b\.?/g, "ml")
    .replace(/\bc\.\s*c\b\.?/g, "cc")
    .replace(/\bn[º°]\s*\d+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * `1.500 cc` is 1500 ml (Dino writes thousands with a dot) while `1.5 lt` and
 * `1,75 lts` are decimals. Dot plus exactly three digits after a non-zero
 * integer is thousands for small units, decimal for kg and litres.
 */
function parseAmount(raw: string, big: boolean): number {
  if (/^[1-9]\d*\.\d{3}$/.test(raw) && !big) return Number(raw.replace(".", ""));
  return Number(raw.replace(",", "."));
}

function toQuantity(raw: string, unitWord: string): Quantity | null {
  const spec = MEASURE_UNITS[unitWord];
  const amount = parseAmount(raw, spec.big) * spec.factor;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, unit: spec.unit };
}

function sameQuantity(a: Quantity, b: Quantity): boolean {
  return a.unit === b.unit && Math.abs(a.amount - b.amount) < 1e-9;
}

const unknown = (reason: "no-size" | "ambiguous" | "invalid"): ProductSize => ({
  status: "unknown",
  reason,
});

function known(
  each: Quantity,
  packCount: number,
  soldByWeight = false,
): ProductSize {
  if (!Number.isInteger(packCount) || packCount < 1 || packCount > MAX_PACK) {
    return unknown("invalid");
  }
  return {
    status: "known",
    packCount,
    each,
    total: { amount: each.amount * packCount, unit: each.unit },
    source: "name",
    soldByWeight,
  };
}

function distinctCounts(re: RegExp, text: string): number[] {
  const found = [...text.matchAll(re)].map((m) => Number(m[1]));
  return [...new Set(found)];
}

export function parseSizeFromName(name: string): ProductSize {
  let text = normalize(name);
  if (!text) return unknown("no-size");

  if (BY_WEIGHT.test(text)) {
    return known({ amount: 1000, unit: "g" }, 1, true);
  }

  // 1. A pack written together with its measure: `4 x 30 mts`, `x3 90 gr`.
  let packCount: number | null = null;
  const combined = MULTIPLIED.exec(text) ?? PACK_THEN_MEASURE.exec(text);
  let measures: Quantity[] = [];
  if (combined) {
    packCount = Number(combined[1]);
    const each = toQuantity(combined[2], combined[3]);
    if (!each) return unknown("invalid");
    measures = [each];
    text = text.slice(0, combined.index) + " " + text.slice(combined.index + combined[0].length);
  }

  // 2. Remaining measures. Different values are ambiguous: never pick one.
  for (const m of text.matchAll(MEASURE_G)) {
    const q = toQuantity(m[1], m[2]);
    if (!q) return unknown("invalid");
    if (!measures.some((existing) => sameQuantity(existing, q))) measures.push(q);
  }
  text = text.replace(MEASURE_G, " ");
  if (measures.length > 1) return unknown("ambiguous");

  if (packCount === null && PACK_THEN_COUNT.test(text)) return unknown("ambiguous");

  // 3. A pack count beside the measure: `x 30 mt. x 4 un.`, `pack x 4 un.`.
  if (packCount === null) {
    const counts = new Set<number>([
      ...distinctCounts(COUNT_WITH_WORD_G, text),
      ...distinctCounts(PACK_PHRASE_G, text),
      ...distinctCounts(X_COUNT_G, text).filter(
        (n) => measures.length > 0 || n <= MAX_BARE_PACK,
      ),
    ]);
    if (counts.size > 1) return unknown("ambiguous");
    if (counts.size === 1) packCount = [...counts][0];
  }

  if (measures.length === 1) return known(measures[0], packCount ?? 1);
  if (packCount !== null) return known({ amount: 1, unit: "unit" }, packCount);
  if (BY_UNIT.test(text)) return known({ amount: 1, unit: "unit" }, 1);
  if (MAPLE.test(text)) return known({ amount: 1, unit: "unit" }, MAPLE_SIZE);
  return unknown("no-size");
}
