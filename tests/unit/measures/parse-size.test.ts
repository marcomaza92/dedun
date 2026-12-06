import { describe, expect, it } from "vitest";
import { parseSizeFromName } from "@/lib/measures";
import {
  CARREFOUR_CASES,
  DINO_CASES,
  UNREADABLE_NAMES,
  type SizeCase,
} from "./real-names";

function expectSize([name, packCount, eachAmount, unit]: SizeCase) {
  const size = parseSizeFromName(name);
  if (size.status !== "known") {
    throw new Error(`"${name}" should be readable, got unknown (${size.reason})`);
  }
  expect(size.packCount, name).toBe(packCount);
  expect(size.each, name).toEqual({ amount: eachAmount, unit });
  expect(size.total.amount, name).toBeCloseTo(eachAmount * packCount, 9);
  expect(size.total.unit, name).toBe(unit);
}

describe("parseSizeFromName: Dino names", () => {
  it.each(DINO_CASES)("%s", (...c) => expectSize(c));
});

describe("parseSizeFromName: Carrefour names", () => {
  it.each(CARREFOUR_CASES)("%s", (...c) => expectSize(c));
});

describe("parseSizeFromName: formats", () => {
  it("reads a dot followed by three digits as thousands for cc and decimals for litres", () => {
    expect(parseSizeFromName("agua x 1.500 cc").status === "known" && parseSizeFromName("agua x 1.500 cc")).toMatchObject({
      total: { amount: 1500, unit: "ml" },
    });
    expect(parseSizeFromName("agua x 1.500 lt")).toMatchObject({
      total: { amount: 1500, unit: "ml" },
    });
    expect(parseSizeFromName("agua x 1,5 lt")).toMatchObject({
      total: { amount: 1500, unit: "ml" },
    });
  });

  it("marks sold-by-weight items", () => {
    expect(parseSizeFromName("ALA DE POLLO X KG.")).toMatchObject({ soldByWeight: true });
    expect(parseSizeFromName("ARROZ X 1 KG.")).toMatchObject({ soldByWeight: false });
  });

  it("is not fooled by an empty or number-only name", () => {
    expect(parseSizeFromName("")).toEqual({ status: "unknown", reason: "no-size" });
    expect(parseSizeFromName("Pilas AA 1.5v")).toEqual({ status: "unknown", reason: "no-size" });
  });

  it("refuses to pick between two different sizes", () => {
    expect(parseSizeFromName("Detergente 750 ml rinde 3 lts")).toEqual({
      status: "unknown",
      reason: "ambiguous",
    });
  });
});

describe("parseSizeFromName: unreadable names", () => {
  it.each(UNREADABLE_NAMES)("%s is size unknown", (name) => {
    expect(parseSizeFromName(name).status).toBe("unknown");
  });
});
