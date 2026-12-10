import { aliasName } from "@/lib/pricing/query";
import type { Purchase } from "../../dashboard/_lib/model";
import { localDay } from "../../lists/_lib/format";
import type { Candidate } from "./model";
import { factorFor, monthName, seasonCategory, type SeasonRule } from "./season";

// PTS section 9. Rules, no AI, and pure, so every suggestion can be checked by
// hand.

/** A product not bought for this many of its own intervals was given up. */
const LAPSED_INTERVALS = 2;
/** ...but never sooner than this, so a late weekly product is not dropped. */
const LAPSED_MIN_DAYS = 60;
const QUANTITY_PURCHASES = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar days as numbers, so time zones and daylight saving cannot interfere. */
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayString = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The month after the one `now` is in, on Córdoba's calendar. */
export function nextMonth(now: Date): { month: number; first: string; last: string } {
  const [year, current] = localDay(now).split("-").map(Number);
  // `Date.UTC` counts months from 0, so `current` already means the next one.
  const first = new Date(Date.UTC(year, current, 1));
  const last = new Date(Date.UTC(year, current + 1, 0));
  return {
    month: first.getUTCMonth() + 1,
    first: first.toISOString().slice(0, 10),
    last: last.toISOString().slice(0, 10),
  };
}

type History = {
  /** The name, category and measure used the last time. */
  name: string;
  category: string;
  measureId: string | null;
  productIds: string[];
  /** Every day it was bought, in any measure. */
  days: Set<string>;
  /** Day → quantity bought that day in `measureId`. */
  quantities: Map<string, number>;
};

/** Purchases grouped by product. The typed name identifies it across stores. */
function histories(purchases: readonly Purchase[]): Map<string, History> {
  const newestFirst = [...purchases].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  const found = new Map<string, History>();
  for (const purchase of newestFirst) {
    for (const line of purchase.lines) {
      const key = aliasName(line.name);
      const history = found.get(key) ?? {
        name: line.name,
        category: line.category ?? "",
        measureId: line.measureId,
        productIds: [],
        days: new Set<string>(),
        quantities: new Map<string, number>(),
      };
      history.days.add(purchase.date);
      // Two maples and two eggs cannot be added up or compared.
      if (line.measureId === history.measureId) {
        history.quantities.set(
          purchase.date,
          (history.quantities.get(purchase.date) ?? 0) + line.quantity,
        );
      }
      if (line.productId) history.productIds.push(line.productId);
      found.set(key, history);
    }
  }
  return found;
}

/** Whether any product was bought on two different days. */
export const hasPattern = (purchases: readonly Purchase[]) =>
  [...histories(purchases).values()].some((history) => history.days.size >= 2);

/**
 * Products bought at least twice whose next expected date falls within next
 * month. A product bought more often than monthly is carried forward by whole
 * intervals into that month.
 */
export function candidates(
  purchases: readonly Purchase[],
  /** Product id → the store's category. */
  storeCategories: ReadonlyMap<string, string>,
  now: Date,
): Candidate[] {
  const month = nextMonth(now);
  const today = dayNumber(localDay(now));

  const found = [...histories(purchases)].flatMap(([key, history]): Candidate[] => {
    const days = [...history.days].sort();
    if (days.length < 2) return [];
    const gaps = days.slice(1).map((day, i) => dayNumber(day) - dayNumber(days[i]));
    const everyDays = Math.max(1, Math.round(median(gaps)));
    const last = dayNumber(days[days.length - 1]);
    if (today - last > Math.max(LAPSED_INTERVALS * everyDays, LAPSED_MIN_DAYS)) return [];

    const intervals = Math.max(1, Math.ceil((dayNumber(month.first) - last) / everyDays));
    const due = last + intervals * everyDays;
    if (due > dayNumber(month.last)) return [];

    return [
      {
        key,
        name: history.name,
        category: history.category,
        seasonCategory: seasonCategory(history.name, [
          history.category,
          ...history.productIds.map((id) => storeCategories.get(id)),
        ]),
        everyDays,
        dueOn: dayString(due),
        measureId: history.measureId,
        usual: median(
          days
            .flatMap((day) => history.quantities.get(day) ?? [])
            .slice(-QUANTITY_PURCHASES),
        ),
      },
    ];
  });

  return found.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.name.localeCompare(b.name, "es"));
}

/** Whole units, and never none: a suggested product is at least one. */
const whole = (quantity: number) => Math.max(1, Math.round(quantity));

/** What to suggest in `month`, and what it would be without the season. */
export function quantities(candidate: Candidate, rules: readonly SeasonRule[], month: number) {
  const factor = candidate.seasonCategory
    ? factorFor(rules, candidate.seasonCategory, month)
    : 1;
  return {
    usual: whole(candidate.usual),
    // In hundredths, so 5 × 0.7 is exactly 3.5 and rounds up.
    suggested: whole((candidate.usual * Math.round(factor * 100)) / 100),
  };
}

/** "La", "Lo", "Las" or "Los", guessed from the product's first word. */
function pronoun(name: string): string {
  const first = name.trim().split(/\s+/)[0].toLowerCase();
  if (first.endsWith("as")) return "Las";
  if (first.endsWith("os")) return "Los";
  return first.endsWith("a") || ["leche", "carne", "sal", "miel"].includes(first) ? "La" : "Lo";
}

/** "La comprás cada 35 días y te toca el 2 de enero. Solés llevar 2 (Maple)." */
export function reason(candidate: Candidate, measure?: string): string {
  const [, month, day] = candidate.dueOn.split("-").map(Number);
  const often = candidate.everyDays === 1 ? "todos los días" : `cada ${candidate.everyDays} días`;
  return `${pronoun(candidate.name)} comprás ${often} y te toca el ${day} de ${monthName(month)}. Solés llevar ${whole(candidate.usual)}${measure ? ` (${measure})` : ""}.`;
}

/** "Leche, yerba, arroz y 11 más." from the first word of each product. */
export function summary(names: readonly string[]): string {
  const words = names.map((name, i) => {
    const word = name.trim().split(/\s+/)[0].toLowerCase();
    return i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  });
  if (words.length <= 1) return `${words.join("")}.`;
  if (words.length <= 4) return `${words.slice(0, -1).join(", ")} y ${words.at(-1)}.`;
  return `${words.slice(0, 3).join(", ")} y ${words.length - 3} más.`;
}
