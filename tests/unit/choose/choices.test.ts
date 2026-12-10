import { describe, expect, it } from "vitest";
import { compareStores, needsChoice } from "@/app/(shopping)/lists/[id]/choose/_lib/choices";
import { matchedPrices } from "@/app/(shopping)/lists/[id]/choose/_lib/matches";
import type { ChoiceItem, StorePrices } from "@/app/(shopping)/lists/[id]/choose/_lib/model";

const item = (id: string, prices: StorePrices, extra: Partial<ChoiceItem> = {}): ChoiceItem => ({
  id,
  name: id,
  quantity: 1,
  unitPrice: null,
  version: 1,
  matchStatus: "matched",
  measure: null,
  prices,
  outdated: false,
  ...extra,
});

describe("what still needs a choice", () => {
  it("asks for new products, not for chosen or skipped ones", () => {
    expect(needsChoice(item("a", {}, { matchStatus: "needs_choice" }))).toBe(true);
    expect(needsChoice(item("a", {}, { matchStatus: "not_found" }))).toBe(true);
    expect(needsChoice(item("a", {}, { matchStatus: "skipped" }))).toBe(false);
    expect(needsChoice(item("a", {}))).toBe(false);
  });
});

describe("totals per store", () => {
  it("adds up each store by quantity and says what combining saves", () => {
    const result = compareStores([
      item("Yerba", { dino: 100, carrefour: 90 }, { quantity: 2 }),
      item("Leche", { dino: 50, carrefour: 80 }),
    ]);
    expect(result.stores.dino).toEqual({ total: 250, missing: [] });
    expect(result.stores.carrefour).toEqual({ total: 260, missing: [] });
    expect(result.combined.total).toBe(230);
    expect(result.combined.from.carrefour.map((i) => i.name)).toEqual(["Yerba"]);
    expect(result.combined.from.dino.map((i) => i.name)).toEqual(["Leche"]);
    expect(result.cheapest).toBe("combined");
    expect(result.saving).toBe(20);
  });

  it("flags what a store does not have and never calls it the cheapest", () => {
    const result = compareStores([
      item("Yerba", { dino: 100, carrefour: 90 }),
      item("Huevos", { dino: 500 }),
    ]);
    expect(result.stores.carrefour.total).toBe(90);
    expect(result.stores.carrefour.missing.map((i) => i.name)).toEqual(["Huevos"]);
    expect(result.cheapest).toBe("combined");
    expect(result.saving).toBe(10);
  });

  it("prefers one store when splitting the trip saves nothing", () => {
    const result = compareStores([item("a", { dino: 10, carrefour: 20 })]);
    expect(result.cheapest).toBe("dino");
    expect(result.saving).toBe(0);
  });

  it("claims no saving when neither store has everything", () => {
    const result = compareStores([item("a", { dino: 10 }), item("b", { carrefour: 20 })]);
    expect(result.cheapest).toBe("combined");
    expect(result.saving).toBe(0);
  });

  it("calls nothing the cheapest while a product has no price anywhere", () => {
    const result = compareStores([item("a", { dino: 10, carrefour: 20 }), item("b", {})]);
    expect(result.combined.missing.map((i) => i.name)).toEqual(["b"]);
    expect(result.cheapest).toBeNull();
  });

  it("leaves out skipped and unchosen products", () => {
    const result = compareStores([
      item("a", { dino: 10 }, { matchStatus: "skipped" }),
      item("b", { dino: 10 }, { matchStatus: "needs_choice" }),
    ]);
    expect(result.chosen).toEqual([]);
    expect(result.cheapest).toBeNull();
  });
});

describe("prices of matched products", () => {
  const entry = (store: "dino" | "carrefour", price: number, fetchedAt: string) => ({
    productId: "p",
    store,
    storeProductId: `${store}-${price}`,
    barcode: null,
    price,
    fetchedAt,
  });
  const match = (store: "dino" | "carrefour") => ({
    store,
    productId: "p",
    chosenBy: "user" as const,
  });
  const now = new Date("2026-12-10T15:00:00Z");

  it("takes the latest price in each matched store", () => {
    const entries = [
      entry("dino", 90, "2026-12-01T00:00:00Z"),
      entry("dino", 100, "2026-12-10T01:00:00Z"),
      entry("carrefour", 80, "2026-12-10T01:00:00Z"),
    ];
    expect(matchedPrices([match("dino")], entries, now)).toEqual({
      prices: { dino: 100 },
      pricedAt: { dino: "2026-12-10T01:00:00Z" },
      outdated: false,
    });
  });

  it("is outdated when a price is from an earlier day or missing", () => {
    expect(
      matchedPrices([match("dino")], [entry("dino", 90, "2026-12-09T23:00:00Z")], now).outdated,
    ).toBe(true);
    expect(matchedPrices([match("carrefour")], [], now)).toEqual({
      prices: {},
      pricedAt: {},
      outdated: true,
    });
  });
});
