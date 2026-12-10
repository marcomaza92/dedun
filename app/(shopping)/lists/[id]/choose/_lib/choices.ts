import { normalizeQuery } from "@/lib/pricing/query";
import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import type { ChoiceItem } from "./model";

// What was chosen for each product, with its price in each store. The list
// itself keeps only the price paid; this lives in the browser until DEV-10
// saves matches in the database.

export type Choice = {
  /** The item's name when it was chosen. A new name needs a new choice. */
  query: string;
  store: StoreId;
  /** Per store, for the same barcode. A store without it has no entry. */
  prices: Partial<Record<StoreId, number>>;
};

export type Choices = Record<string, Choice>;

const storageKey = (listId: string) => `dedun-choices:${listId}`;

export function loadChoices(listId: string): Choices {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(listId)) ?? "{}");
    return typeof saved === "object" && saved !== null ? (saved as Choices) : {};
  } catch {
    return {};
  }
}

export function saveChoices(listId: string, choices: Choices): void {
  try {
    localStorage.setItem(storageKey(listId), JSON.stringify(choices));
  } catch {
    // Private mode or a full disk: the totals last for this visit only.
  }
}

const renamed = (item: ChoiceItem, choice: Choice | undefined) =>
  choice !== undefined && choice.query !== normalizeQuery(item.name);

export const needsChoice = (item: ChoiceItem, choices: Choices) =>
  item.matchStatus === "needs_choice" ||
  item.matchStatus === "not_found" ||
  (item.matchStatus === "matched" && renamed(item, choices[item.id]));

export const isChosen = (item: ChoiceItem, choices: Choices) =>
  item.matchStatus === "matched" && !renamed(item, choices[item.id]);

export type StoreTotal = { total: number; /** Chosen products with no price here. */ missing: number };

/** What the chosen products would cost in each store. */
export function storeTotals(
  items: readonly ChoiceItem[],
  choices: Choices,
): Record<StoreId, StoreTotal> {
  const totals = Object.fromEntries(
    STORE_IDS.map((store) => [store, { total: 0, missing: 0 }]),
  ) as Record<StoreId, StoreTotal>;
  for (const item of items) {
    if (!isChosen(item, choices)) continue;
    const choice = choices[item.id];
    // A price typed over the chosen one, or a choice made on another device,
    // says nothing reliable about either store.
    const current = choice && choice.prices[choice.store] === item.unitPrice;
    for (const store of STORE_IDS) {
      const price = current ? choice.prices[store] : undefined;
      if (price === undefined) totals[store].missing++;
      else totals[store].total += price * item.quantity;
    }
  }
  return totals;
}
