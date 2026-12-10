import { describe, expect, it } from "vitest";
import {
  isChosen,
  needsChoice,
  storeTotals,
  type Choices,
} from "@/app/(shopping)/lists/[id]/choose/_lib/choices";
import type { ChoiceItem } from "@/app/(shopping)/lists/[id]/choose/_lib/model";

const item = (id: string, extra: Partial<ChoiceItem> = {}): ChoiceItem => ({
  id,
  name: "Yerba",
  quantity: 2,
  unitPrice: 100,
  version: 1,
  matchStatus: "matched",
  measure: null,
  ...extra,
});

const choice = { query: "Yerba", store: "dino", prices: { dino: 100, carrefour: 90 } } as const;

describe("what still needs a choice", () => {
  it("asks for new products, not for chosen or skipped ones", () => {
    expect(needsChoice(item("a", { matchStatus: "needs_choice" }), {})).toBe(true);
    expect(needsChoice(item("a", { matchStatus: "skipped" }), {})).toBe(false);
    expect(needsChoice(item("a"), { a: choice })).toBe(false);
  });

  it("asks again after the product is renamed", () => {
    const renamed = item("a", { name: "Café" });
    expect(needsChoice(renamed, { a: choice })).toBe(true);
    expect(isChosen(renamed, { a: choice })).toBe(false);
  });
});

describe("totals per store", () => {
  it("multiplies each store's price by the quantity", () => {
    expect(storeTotals([item("a")], { a: choice })).toEqual({
      dino: { total: 200, missing: 0 },
      carrefour: { total: 180, missing: 0 },
    });
  });

  it("counts what a store does not have instead of adding zero silently", () => {
    const choices: Choices = { a: { ...choice, prices: { dino: 100 } } };
    expect(storeTotals([item("a")], choices).carrefour).toEqual({ total: 0, missing: 1 });
  });

  it("does not trust a choice once the price was typed over", () => {
    expect(storeTotals([item("a", { unitPrice: 50 })], { a: choice }).dino).toEqual({
      total: 0,
      missing: 1,
    });
  });
});
