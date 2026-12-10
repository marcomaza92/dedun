// PTS section 9: season factors by category and month for Argentina. The
// defaults are assumptions to tune; each user can change them.

export const SEASON_CATEGORIES = [
  "Harinas",
  "Arroz y fideos",
  "Bebidas",
  "Frutas y verduras",
  "Infusiones",
] as const;

export type SeasonCategory = (typeof SEASON_CATEGORIES)[number];

/** A factor for one category in one month (1 to 12). 1 means no change. */
export type SeasonRule = { category: SeasonCategory; month: number; factor: number };

export const MIN_FACTOR = 0.1;
export const MAX_FACTOR = 3;

export const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export const monthName = (month: number) => MONTH_NAMES[month - 1];

/** The southern hemisphere's, with summer running from December to March. */
export function seasonName(month: number): "verano" | "otoño" | "invierno" | "primavera" {
  if (month === 12 || month <= 3) return "verano";
  if (month <= 5) return "otoño";
  if (month <= 8) return "invierno";
  return "primavera";
}

const DEFAULTS: Partial<Record<ReturnType<typeof seasonName>, Record<SeasonCategory, number>>> = {
  verano: {
    Harinas: 0.7,
    "Arroz y fideos": 0.8,
    Bebidas: 1.3,
    "Frutas y verduras": 1.2,
    Infusiones: 1,
  },
  invierno: {
    Harinas: 1.2,
    "Arroz y fideos": 1.2,
    Bebidas: 0.8,
    "Frutas y verduras": 0.9,
    Infusiones: 1.2,
  },
};

export const defaultFactor = (category: SeasonCategory, month: number) =>
  DEFAULTS[seasonName(month)]?.[category] ?? 1;

/** The user's own factor, else the default. */
export function factorFor(
  own: readonly SeasonRule[],
  category: SeasonCategory,
  month: number,
): number {
  const rule = own.find((r) => r.category === category && r.month === month);
  return rule ? rule.factor : defaultFactor(category, month);
}

/** The change as a whole percentage: 0.7 is -30. */
export const percentOf = (factor: number) => Math.round(factor * 100) - 100;

/** "30 % menos", "20 % más", "Sin cambios". */
export function changeLabel(factor: number): string {
  const percent = percentOf(factor);
  if (percent === 0) return "Sin cambios";
  return `${Math.abs(percent)} % ${percent < 0 ? "menos" : "más"}`;
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

/** What a typed or store category says. */
const BY_CATEGORY: [RegExp, SeasonCategory][] = [
  [/\bharinas?\b/, "Harinas"],
  [/\b(arroz|arroces|fideos|pastas secas)\b/, "Arroz y fideos"],
  [/\b(bebidas?|gaseosas?|jugos|aguas|cervezas|vinos)\b/, "Bebidas"],
  [/\b(frutas?|verduras?)\b(?! secas)/, "Frutas y verduras"],
  [/\b(infusiones|yerbas?|cafes?|tes)\b/, "Infusiones"],
];

/** What the first word of a product's name says. */
const BY_FIRST_WORD: [RegExp, SeasonCategory][] = [
  [/^(harina|premezcla|semola)s?$/, "Harinas"],
  [/^(arroz|fideo|tallarin|tallarine|spaghetti|noqui|raviole)s?$/, "Arroz y fideos"],
  [/^(gaseosa|agua|jugo|soda|cerveza|vino|coca|pepsi|sprite|fanta)s?$/, "Bebidas"],
  [
    /^(banana|manzana|naranja|mandarina|limon|limone|pera|durazno|frutilla|uva|sandia|melon|palta|kiwi|ciruela|tomate|papa|batata|cebolla|zanahoria|lechuga|zapallo|zapallito|acelga|espinaca|morron|morrone|choclo|ajo)s?$/,
    "Frutas y verduras",
  ],
  [/^(yerba|cafe|te|mate)s?$/, "Infusiones"],
];

/** Names that start like one category and are something else. */
const NOT_SEASONAL = /\b(lavandina|oxigenada|micelar|triturado|fritas|en lata)\b/;

/**
 * dedun's category for a product, or `null` when the season does not change it.
 * Categories are tried first, most specific source first, then the name.
 */
export function seasonCategory(
  name: string,
  categories: readonly (string | null | undefined)[] = [],
): SeasonCategory | null {
  const folded = fold(name);
  if (NOT_SEASONAL.test(folded)) return null;
  for (const category of categories) {
    if (!category) continue;
    const match = BY_CATEGORY.find(([pattern]) => pattern.test(fold(category)));
    if (match) return match[1];
  }
  const first = folded.split(/\s+/)[0];
  return BY_FIRST_WORD.find(([pattern]) => pattern.test(first))?.[1] ?? null;
}
