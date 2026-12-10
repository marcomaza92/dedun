import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import type { ChoiceItem } from "./model";

// What still has to be chosen, and what the chosen products cost per store.

export const needsChoice = (item: ChoiceItem) =>
  item.matchStatus === "needs_choice" || item.matchStatus === "not_found";

export const isChosen = (item: ChoiceItem) => item.matchStatus === "matched";

export type Basket = {
  total: number;
  /** Chosen products with no price here. They are not in the total. */
  missing: ChoiceItem[];
};

export type Comparison = {
  chosen: ChoiceItem[];
  /** Each product where it is cheapest. */
  combined: Basket & { from: Record<StoreId, ChoiceItem[]> };
  /** Everything in one store. */
  stores: Record<StoreId, Basket>;
  /** Only a basket with every chosen product can be the cheapest. */
  cheapest: "combined" | StoreId | null;
  /** What combining saves against the cheapest store that has everything. */
  saving: number;
};

const cents = (amount: number) => Math.round(amount * 100);

export function compareStores(items: readonly ChoiceItem[]): Comparison {
  const chosen = items.filter(isChosen);
  const basket = (): Basket => ({ total: 0, missing: [] });
  const stores = Object.fromEntries(STORE_IDS.map((s) => [s, basket()])) as Comparison["stores"];
  const combined: Comparison["combined"] = {
    ...basket(),
    from: Object.fromEntries(STORE_IDS.map((s) => [s, []])) as unknown as Record<
      StoreId,
      ChoiceItem[]
    >,
  };

  for (const item of chosen) {
    let best: { store: StoreId; price: number } | null = null;
    for (const store of STORE_IDS) {
      const price = item.prices[store];
      if (price === undefined) {
        stores[store].missing.push(item);
        continue;
      }
      stores[store].total += price * item.quantity;
      if (!best || price < best.price) best = { store, price };
    }
    if (best) {
      combined.total += best.price * item.quantity;
      combined.from[best.store].push(item);
    } else {
      combined.missing.push(item);
    }
  }

  let cheapest: Comparison["cheapest"] = null;
  let saving = 0;
  if (chosen.length > 0 && combined.missing.length === 0) {
    const single = STORE_IDS.filter((s) => stores[s].missing.length === 0).sort(
      (a, b) => stores[a].total - stores[b].total,
    )[0];
    const difference = single ? cents(stores[single].total) - cents(combined.total) : null;
    // Splitting the trip is only worth suggesting when it actually saves.
    cheapest = single && difference! <= 0 ? single : "combined";
    saving = difference && difference > 0 ? difference / 100 : 0;
  }
  return { chosen, combined, stores, cheapest, saving };
}
