import { describe, expect, it } from "vitest";
import {
  findOnList,
  isWeighed,
  nameScore,
  suggestions,
} from "@/app/(shopping)/lists/[id]/scan/_lib/match";
import { item, line } from "./helpers";

describe("isWeighed", () => {
  it("recognises a scale label: 13 digits starting with 2", () => {
    expect(isWeighed("2000123043700")).toBe(true);
    expect(isWeighed("7790742034502")).toBe(false);
    expect(isWeighed("20001234")).toBe(false);
  });
});

describe("nameScore", () => {
  it.each([
    ["Leche 1 L", "Leche entera La Serenísima 1 L"],
    ["leche", "LECHE LA SERENISIMA ENTERA SACHET X 1 LT"],
    ["Yerba 1 kg", "Yerba mate Amanda x 1000 g"],
    ["fideos", "Fideo Matarazzo tirabuzón 500 g"],
    ["queso cremoso", "Queso cremoso La Paulina"],
  ])("finds %s in %s", (typed, product) => {
    expect(nameScore(typed, product)).toBeGreaterThan(0);
  });

  it.each([
    ["leche", "Dulce de leche Sancor 400 g"],
    ["Leche 1 L", "Leche en polvo Nido 800 g"],
    ["Leche 1 L", "Leche entera 500 ml"],
    ["leche descremada", "Leche entera La Serenísima 1 L"],
    ["arroz", "Alfajores Havanna x 6"],
    ["", "Alfajores Havanna x 6"],
  ])("does not find %s in %s", (typed, product) => {
    expect(nameScore(typed, product)).toBe(0);
  });
});

describe("findOnList", () => {
  const milk = item("1", "Leche");
  const skimmed = item("2", "Leche descremada");
  const yerba = item("3", "Yerba", { barcodes: ["7790000000001"] });
  const items = [milk, skimmed, yerba];

  it("finds a chosen product by its barcode, whatever it is called", () => {
    const found = findOnList(items, [], { barcode: "7790000000001", name: "Amanda 1 kg" });
    expect(found).toEqual({ item: yerba, line: null });
  });

  it("takes the closest name", () => {
    const found = findOnList(items, [], { barcode: "1", name: "Leche descremada Sancor 1 L" });
    expect(found.item).toBe(skimmed);
  });

  it("returns the line of something scanned before", () => {
    const inCart = line({ itemId: "1", barcode: "7790742034502" });
    expect(findOnList(items, [inCart], { barcode: "7790742034502", name: null })).toEqual({
      item: milk,
      line: inCart,
    });
  });

  it("does not give an item that is already in the cart to another product", () => {
    const inCart = line({ itemId: "1", barcode: "7790742034502" });
    expect(findOnList(items, [inCart], { barcode: "7791234567890", name: "Leche Sancor" })).toEqual(
      { item: null, line: null },
    );
  });

  it("is not on the list when nothing answers", () => {
    expect(findOnList(items, [], { barcode: "1", name: "Alfajores" }).item).toBeNull();
    expect(findOnList(items, [], { barcode: "1", name: null }).item).toBeNull();
  });
});

describe("suggestions", () => {
  const items = [
    item("1", "Arroz"),
    item("2", "Queso cremoso", { category: "Frescos" }),
    item("3", "Tomate", { category: "Verdulería" }),
    item("4", "Yerba"),
    item("5", "Aceite"),
  ];
  const names = (typed: string, cart = [line({ itemId: "4" })]) =>
    suggestions(items, cart, typed).map((i) => i.name);

  it("offers what is still missing, the usually weighed first", () => {
    expect(names("")).toEqual(["Queso cremoso", "Tomate", "Arroz", "Aceite"]);
  });

  it("filters as the user types, ignoring accents and case", () => {
    expect(names("TOMA")).toEqual(["Tomate"]);
  });

  it("keeps the others once one is picked", () => {
    expect(names("Queso cremoso")).toContain("Tomate");
  });
});
