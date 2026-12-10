import { describe, expect, it } from "vitest";
import { age, priceHint } from "@/app/(shopping)/lists/[id]/scan/_lib/copy";
import { draftFor, toEntry } from "@/app/(shopping)/lists/[id]/scan/_lib/draft";
import { parseCartEntry } from "@/app/(shopping)/lists/[id]/scan/_lib/entry";
import type { Lookup, ScanData } from "@/app/(shopping)/lists/[id]/scan/_lib/model";
import { withCart } from "@/app/(shopping)/lists/_lib/cart";
import { item, line } from "./helpers";

const CODE = "7790742034502";
const SCALE = "2000123043700";
const milk = item("1", "Leche 1 L", { quantity: 2 });
const cheese = item("2", "Queso cremoso");
const data: ScanData = { items: [milk, cheese], cart: [] };
const found: Lookup = {
  status: "found",
  name: "Leche entera La Serenísima 1 L",
  prices: { dino: { price: 2480, seenAt: new Date().toISOString() } },
};

const entryOf = (result: ReturnType<typeof toEntry>) => {
  if (!("entry" in result)) throw new Error("expected an entry");
  return result.entry;
};

describe("draftFor", () => {
  it("starts from the online price and the quantity on the list", () => {
    expect(draftFor(CODE, found, data, "dino")).toMatchObject({
      kind: "known",
      itemId: "1",
      price: "2.480,00",
      quantity: 2,
      inCart: false,
    });
  });

  it("leaves the price empty when this store has none", () => {
    expect(draftFor(CODE, found, data, "carrefour").price).toBe("");
  });

  it("shows the corrected shelf price again", () => {
    const cart = [line({ itemId: "1", barcode: CODE, unitPrice: 2650, quantity: 3 })];
    expect(draftFor(CODE, found, { ...data, cart }, "dino")).toMatchObject({
      price: "2.650,00",
      quantity: 3,
      inCart: true,
    });
  });

  it("asks for the name when nobody knows the barcode", () => {
    expect(draftFor(CODE, { status: "not-found" }, data, "dino")).toMatchObject({
      kind: "unknown",
      lookupFailed: false,
      name: "",
    });
    expect(draftFor(CODE, { status: "failed" }, data, "dino").lookupFailed).toBe(true);
  });

  it("asks what a scale label is", () => {
    expect(draftFor(SCALE, null, data, "dino")).toMatchObject({
      kind: "weighed",
      quantity: 1,
      price: "",
    });
  });
});

describe("toEntry", () => {
  it("saves a listed product under its name on the list", () => {
    const draft = { ...draftFor(CODE, found, data, "dino"), price: "2650" };
    expect(entryOf(toEntry(draft, data, "dino"))).toEqual({
      itemId: "1",
      addToList: false,
      name: "Leche 1 L",
      barcode: CODE,
      store: "dino",
      quantity: 2,
      unitPrice: 2650,
    });
  });

  it("offers to add a product that is not on the list", () => {
    const empty = { items: [], cart: [] };
    const draft = draftFor(CODE, found, empty, "dino");
    expect(entryOf(toEntry(draft, empty, "dino")).addToList).toBe(true);
    expect(entryOf(toEntry({ ...draft, addToList: false }, empty, "dino")).addToList).toBe(false);
  });

  it("matches what was typed for a scale label with the list", () => {
    const draft = { ...draftFor(SCALE, null, data, "dino"), name: "queso cremoso", price: "4370" };
    expect(entryOf(toEntry(draft, data, "dino"))).toMatchObject({
      itemId: "2",
      name: "Queso cremoso",
      addToList: false,
    });
  });

  it("matches a typed name with the list", () => {
    const draft = {
      ...draftFor(CODE, { status: "not-found" }, data, "dino"),
      name: "Leche",
      price: "10",
    };
    expect(entryOf(toEntry(draft, data, "dino")).itemId).toBe("1");
  });

  it("needs a name and a price", () => {
    const draft = draftFor(CODE, { status: "not-found" }, data, "dino");
    expect(toEntry(draft, data, "dino")).toEqual({
      errors: { name: expect.any(String), price: expect.any(String) },
    });
  });
});

describe("parseCartEntry", () => {
  const entry = {
    itemId: null,
    addToList: false,
    name: " Leche ",
    barcode: CODE,
    store: "dino",
    quantity: 1,
    unitPrice: 10.005,
  };

  it("cleans and rounds what the browser sent", () => {
    expect(parseCartEntry(entry)).toMatchObject({ name: "Leche", unitPrice: 10.01 });
  });

  it.each([
    { name: " " },
    { quantity: 0 },
    { unitPrice: -1 },
    { unitPrice: Number.NaN },
    { store: "otro" },
    { barcode: "abc" },
    { itemId: "1" },
    { addToList: "yes" },
  ])("refuses %o", (wrong) => {
    expect(parseCartEntry({ ...entry, ...wrong })).toBeNull();
  });
});

describe("copy", () => {
  const now = new Date("2026-12-10T15:00:00Z");

  it.each([
    ["2026-12-10T12:00:00Z", "de hoy"],
    ["2026-12-09T12:00:00Z", "de ayer"],
    ["2026-12-07T12:00:00Z", "de hace 3 días"],
    ["2026-11-26T12:00:00Z", "de hace 2 semanas"],
  ])("ages %s as %s", (seenAt, expected) => {
    expect(age(seenAt, now)).toBe(expected);
  });

  it("says when the store the user is in has no price", () => {
    const prices = { carrefour: { price: 3000, seenAt: now.toISOString() } };
    expect(priceHint(prices, "dino", now)).toBe(
      "Todavía no tenemos el precio de Dino. Precio online en Carrefour: $ 3.000,00, de hoy.",
    );
    expect(priceHint({}, "dino", now)).toBe("Todavía no tenemos el precio de Dino.");
  });
});

describe("withCart", () => {
  it("buys the list, with the quantity and price of what was scanned, plus the extras", () => {
    const items = [
      { ...milk, unitPrice: 2480 },
      { ...cheese, unitPrice: null },
    ];
    const cart = [
      line({ id: "a", itemId: "1", quantity: 3, unitPrice: 2650 }),
      line({ id: "b", name: "Alfajores", unitPrice: 9800 }),
    ];
    expect(withCart(items, cart).map(({ name, quantity, unitPrice }) => ({
      name,
      quantity,
      unitPrice,
    }))).toEqual([
      { name: "Leche 1 L", quantity: 3, unitPrice: 2650 },
      { name: "Queso cremoso", quantity: 1, unitPrice: null },
      { name: "Alfajores", quantity: 1, unitPrice: 9800 },
    ]);
  });
});
