import { describe, expect, it } from "vitest";
import {
  BUILT_IN_MEASURES,
  linePrice,
  matchMeasure,
  parseSizeFromName,
  pricePerBaseUnit,
  pricePerItem,
  resolveProductSize,
  validateMeasure,
  type Measure,
} from "@/lib/measures";

const maple = BUILT_IN_MEASURES.find((m) => m.name === "maple") as Measure;
const pack = BUILT_IN_MEASURES.find((m) => m.name === "pack") as Measure;

const product = (name: string, price: number) => ({
  name,
  price,
  size: parseSizeFromName(name),
});

describe("validateMeasure", () => {
  it("accepts a fixed measure and normalizes it", () => {
    expect(
      validateMeasure({ name: "  Bandeja   de huevos ", kind: "fixed", amount: "18,5", baseUnit: "unit" }, BUILT_IN_MEASURES),
    ).toEqual({
      ok: true,
      draft: { name: "Bandeja de huevos", kind: "fixed", amount: 18.5, baseUnit: "unit" },
    });
  });

  it("accepts a container without an amount and drops any amount sent", () => {
    expect(
      validateMeasure({ name: "Caja", kind: "container", amount: 5, baseUnit: "g" }, BUILT_IN_MEASURES),
    ).toEqual({
      ok: true,
      draft: { name: "Caja", kind: "container", amount: null, baseUnit: null },
    });
  });

  it("rejects a name that matches a built-in ignoring case and accents", () => {
    const result = validateMeasure({ name: "MÁPLE", kind: "container" }, BUILT_IN_MEASURES);
    expect(result).toEqual({ ok: false, errors: ["name-taken"] });
  });

  it("lets a measure keep its own name while being edited", () => {
    const mine: Measure = { id: "m1", ownerId: "u1", name: "bandeja", kind: "fixed", amount: 18, baseUnit: "unit" };
    const existing = [...BUILT_IN_MEASURES, mine];
    expect(validateMeasure({ name: "Bandeja", kind: "fixed", amount: 20, baseUnit: "unit" }, existing).ok).toBe(false);
    expect(validateMeasure({ name: "Bandeja", kind: "fixed", amount: 20, baseUnit: "unit" }, existing, "m1").ok).toBe(true);
  });

  it.each([
    ["empty name", { name: " ", kind: "container" }, ["name-required"]],
    ["long name", { name: "x".repeat(41), kind: "container" }, ["name-too-long"]],
    ["unknown kind", { name: "Caja", kind: "other" }, ["kind-invalid"]],
    ["zero amount", { name: "Caja", kind: "fixed", amount: 0, baseUnit: "g" }, ["amount-invalid"]],
    ["blank amount", { name: "Caja", kind: "fixed", amount: " ", baseUnit: "g" }, ["amount-invalid"]],
    ["text amount", { name: "Caja", kind: "fixed", amount: "abc", baseUnit: "g" }, ["amount-invalid"]],
    ["missing unit", { name: "Caja", kind: "fixed", amount: 5 }, ["base-unit-invalid"]],
    ["bad unit", { name: "Caja", kind: "fixed", amount: 5, baseUnit: "kg" }, ["base-unit-invalid"]],
  ])("rejects %s", (_label, input, errors) => {
    expect(validateMeasure(input, BUILT_IN_MEASURES)).toEqual({ ok: false, errors });
  });
});

describe("maple (fixed measure of 30 eggs)", () => {
  it("is built in as 30 units", () => {
    expect(maple).toMatchObject({ kind: "fixed", amount: 30, baseUnit: "unit", ownerId: null });
  });

  it("matches only the 30-egg product, not 6 or 12", () => {
    const result = matchMeasure(maple, [
      product("Huevos blancos Avicoper 6 uni", 2000),
      product("Huevos color Carrefour extra 12 u.", 3500),
      product("Huevos blancos Avicoper 30 uni", 8000),
    ]);
    expect(result.kind).toBe("exact");
    if (result.kind === "exact") {
      expect(result.matches.map((p) => p.name)).toEqual(["Huevos blancos Avicoper 30 uni"]);
    }
  });

  it("offers the nearest sizes when the store has no 30-egg maple, without converting", () => {
    const result = matchMeasure(maple, [
      product("Huevos blancos Avicoper 6 uni", 2000),
      product("Huevos frescos blancos Carrefour 12 u.", 3500),
      product("Huevos de pascuas para pintar", 900),
      product("Jabón en pan Bulnez 150 grs", 700),
    ]);
    expect(result.kind).toBe("nearest");
    if (result.kind === "nearest") {
      expect(result.options.map((p) => p.name)).toEqual([
        "Huevos frescos blancos Carrefour 12 u.",
        "Huevos blancos Avicoper 6 uni",
      ]);
    }
  });

  it("matches nothing when no product has a readable size in that unit", () => {
    expect(matchMeasure(maple, [product("Jabón en pan Bulnez 150 grs", 700)])).toEqual({ kind: "none" });
    expect(matchMeasure(maple, [product("Huevos de pascuas para pintar", 900)])).toEqual({ kind: "none" });
  });

  it("prices one egg and one maple for comparison", () => {
    const eggs = product("Huevos blancos Avicoper 30 uni", 9000);
    expect(pricePerBaseUnit(eggs.price, eggs.size)).toEqual({ price: 300, per: "unit" });
    expect(linePrice(eggs.price, 2)).toBe(18000);
  });
});

describe("x3 soap pack (container measure)", () => {
  const soap = product("Jabón de tocador Dove Original Multipack x3 90 grs", 4500);

  it("has pack count 3 with 90 g each", () => {
    expect(soap.size).toMatchObject({ status: "known", packCount: 3, each: { amount: 90, unit: "g" }, total: { amount: 270, unit: "g" } });
  });

  it("quantity 1 costs one pack, price per soap is shown for comparison", () => {
    expect(linePrice(soap.price, 1)).toBe(4500);
    expect(pricePerItem(soap.price, soap.size)).toBe(1500);
  });

  it("compares by price per kg over the whole pack content", () => {
    const unit = pricePerBaseUnit(soap.price, soap.size);
    expect(unit?.per).toBe("kg");
    expect(unit?.price).toBeCloseTo(16666.67, 2);
  });

  it("fits a container measure whatever it contains, leaving unknown sizes out", () => {
    const result = matchMeasure(pack, [soap, product("Jabón de tocador Rexona sensible 120 g.", 1800), product("Esponja Bijou vegetal", 500)]);
    expect(result.kind).toBe("exact");
    if (result.kind === "exact") expect(result.matches).toHaveLength(2);
  });
});

describe("unit prices", () => {
  it("uses kg, litre and metre", () => {
    expect(pricePerBaseUnit(1000, parseSizeFromName("Arroz 500 g"))).toEqual({ price: 2000, per: "kg" });
    expect(pricePerBaseUnit(1000, parseSizeFromName("Gaseosa 2 lts"))).toEqual({ price: 500, per: "l" });
    expect(pricePerBaseUnit(1200, parseSizeFromName("Papel higiénico 4 x 30 m."))).toEqual({ price: 10, per: "m" });
  });

  it("leaves unknown sizes out of per-unit rankings", () => {
    const unknown = parseSizeFromName("Esponja Bijou vegetal");
    expect(pricePerBaseUnit(500, unknown)).toBeNull();
    expect(pricePerItem(500, unknown)).toBeNull();
  });
});

describe("resolveProductSize", () => {
  it("prefers the name, which is more precise than Dino's rounded field", () => {
    const size = resolveProductSize({
      name: "JABON  PROTEX AVENA Y PROBIOTICOS  125 GR.",
      structured: { contenidoTotal: "0.13", rangocapacidad: "Hasta 10 Gr." },
    });
    expect(size).toMatchObject({ status: "known", source: "name", total: { amount: 125, unit: "g" } });
  });

  it("falls back to the structured fields when the name has no size", () => {
    const size = resolveProductSize({
      name: "SHAMPOO JOHNSON BABY GOTAS DE BRILLO X200",
      structured: { contenidoTotal: "0.2", rangocapacidad: "Hasta 250 CC." },
    });
    expect(size).toMatchObject({ status: "known", source: "structured", total: { amount: 200, unit: "ml" } });
  });

  it("stays unknown when neither source can be read", () => {
    expect(resolveProductSize({ name: "Esponja Bijou vegetal" }).status).toBe("unknown");
    expect(
      resolveProductSize({ name: "Esponja Bijou vegetal", structured: { contenidoTotal: "1.0", rangocapacidad: "" } }).status,
    ).toBe("unknown");
  });
});
