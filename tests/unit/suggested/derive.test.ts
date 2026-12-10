import { describe, expect, it } from "vitest";
import type { Purchase } from "@/app/(shopping)/dashboard/_lib/model";
import {
  candidates,
  hasPattern,
  median,
  nextMonth,
  quantities,
  reason,
  summary,
} from "@/app/(shopping)/suggested/_lib/derive";
import {
  changeLabel,
  defaultFactor,
  factorFor,
  seasonCategory,
} from "@/app/(shopping)/suggested/_lib/season";

// PTS section 9. "Today" is 10 December 2026, so next month is January 2027.
const NOW = new Date("2026-12-10T15:00:00Z");

const bought = (date: string, ...lines: [name: string, quantity: number][]): Purchase => ({
  store: null,
  date,
  createdAt: `${date}T12:00:00Z`,
  lines: lines.map(([name, quantity]) => ({
    productId: null,
    name,
    category: null,
    quantity,
    unitPrice: null,
    measureId: null,
  })),
});

/** A purchase of eggs, each line in its own measure. */
const eggs = (date: string, ...lines: [quantity: number, measureId: string | null][]): Purchase => ({
  ...bought(date),
  lines: lines.map(([quantity, measureId]) => ({
    productId: null,
    name: "Huevos",
    category: null,
    quantity,
    unitPrice: null,
    measureId,
  })),
});

const find = (purchases: Purchase[]) => candidates(purchases, new Map(), NOW);

describe("next month", () => {
  it("rolls over the year", () => {
    expect(nextMonth(NOW)).toEqual({ month: 1, first: "2027-01-01", last: "2027-01-31" });
  });

  it("uses Córdoba's calendar, not UTC's", () => {
    // Still 31 January in Córdoba.
    expect(nextMonth(new Date("2027-02-01T01:00:00Z")).month).toBe(2);
  });
});

describe("candidates", () => {
  it("takes the median days between purchases", () => {
    // Gaps of 30, 35 and 60 days.
    const [yerba] = find([
      bought("2026-07-25", ["Yerba", 1]),
      bought("2026-08-24", ["Yerba", 2]),
      bought("2026-09-28", ["Yerba", 2]),
      bought("2026-11-27", ["Yerba", 3]),
    ]);
    expect(yerba).toMatchObject({ everyDays: 35, dueOn: "2027-01-01", usual: 2 });
  });

  it("keeps the measure of the last purchase", () => {
    const [found] = find([
      eggs("2026-11-12", [1, "maple"]),
      eggs("2026-12-10", [2, "maple"]),
    ]);
    expect(found).toMatchObject({ measureId: "maple", usual: 1.5 });
    expect(reason(found, "Maple")).toMatch(/Solés llevar 2 \(Maple\)\.$/);
  });

  it("never mixes quantities of different measures", () => {
    const [found] = find([
      eggs("2026-10-15", [3, "maple"]),
      eggs("2026-11-12", [12, "unit"]),
      // The same day in both: only the maples count.
      eggs("2026-12-10", [1, "maple"], [6, "unit"]),
    ]);
    // Every day still counts for how often; the 12 and the 6 do not count for how many.
    expect(found).toMatchObject({ measureId: "maple", everyDays: 28, usual: 2 });
  });

  it("needs two different days", () => {
    const sameDay = [bought("2026-12-01", ["Yerba", 1]), bought("2026-12-01", ["Yerba", 1])];
    expect(find(sameDay)).toEqual([]);
    expect(hasPattern(sameDay)).toBe(false);
  });

  it("leaves out a product due after next month", () => {
    const purchases = [bought("2026-09-01", ["Sal", 1]), bought("2026-12-01", ["Sal", 1])];
    expect(find(purchases)).toEqual([]);
    expect(hasPattern(purchases)).toBe(true);
  });

  it("carries a weekly product forward into next month", () => {
    const [milk] = find([bought("2026-12-01", ["Leche", 6]), bought("2026-12-08", ["Leche", 6])]);
    expect(milk).toMatchObject({ everyDays: 7, dueOn: "2027-01-05" });
  });

  it("drops a product the user stopped buying", () => {
    expect(find([bought("2026-05-01", ["Leche", 1]), bought("2026-06-01", ["Leche", 1])])).toEqual(
      [],
    );
  });

  it("treats the same name with other spacing or capitals as one product", () => {
    const [only] = find([
      bought("2026-11-05", ["yerba  amanda", 1]),
      bought("2026-12-05", ["Yerba Amanda", 1]),
    ]);
    expect(only.name).toBe("Yerba Amanda");
  });

  it("uses the median of the last three quantities only", () => {
    const [rice] = find([
      bought("2026-08-07", ["Arroz", 50]),
      bought("2026-09-06", ["Arroz", 1]),
      bought("2026-10-06", ["Arroz", 4]),
      bought("2026-11-05", ["Arroz", 2]),
    ]);
    expect(rice.usual).toBe(2);
  });
});

describe("quantity", () => {
  const of = (name: string, usual: number) => ({
    key: name,
    name,
    category: "",
    seasonCategory: seasonCategory(name),
    everyDays: 30,
    dueOn: "2027-01-05",
    measureId: null,
    usual,
  });

  it("applies January's factors and rounds to whole units", () => {
    expect(quantities(of("Gaseosa cola", 4), [], 1)).toEqual({ usual: 4, suggested: 5 });
    expect(quantities(of("Harina 000", 3), [], 1)).toEqual({ usual: 3, suggested: 2 });
    expect(quantities(of("Leche", 8), [], 1)).toEqual({ usual: 8, suggested: 8 });
  });

  it("rounds an exact half up", () => {
    expect(quantities(of("Harina", 5), [], 1).suggested).toBe(4);
  });

  it("never suggests none", () => {
    expect(quantities(of("Harina", 0.4), [], 1).suggested).toBe(1);
  });

  it("prefers the user's own factor", () => {
    const rules = [{ category: "Bebidas" as const, month: 1, factor: 2 }];
    expect(quantities(of("Gaseosa", 4), rules, 1).suggested).toBe(8);
    expect(factorFor(rules, "Bebidas", 2)).toBe(defaultFactor("Bebidas", 2));
  });
});

describe("season categories", () => {
  it.each([
    ["Harina 000 1 kg", "Harinas"],
    ["Fideos tirabuzón", "Arroz y fideos"],
    ["Gaseosa cola 2,25 l", "Bebidas"],
    ["Tomates redondos", "Frutas y verduras"],
    ["Yerba Mate Amanda 1 kg", "Infusiones"],
    ["Té en saquitos", "Infusiones"],
    ["Leche La Serenísima 1 l", null],
    ["Vinagre de alcohol", null],
    ["Agua lavandina", null],
    ["Papas fritas", null],
  ])("%s → %s", (name, category) => {
    expect(seasonCategory(name)).toBe(category);
  });

  it("reads the category before the name", () => {
    expect(seasonCategory("Manaos 2 l", ["", "Bebidas"])).toBe("Bebidas");
    expect(seasonCategory("Mix", ["Frutas secas"])).toBeNull();
  });

  it("describes a factor in words", () => {
    expect([0.7, 1, 1.3].map(changeLabel)).toEqual(["30 % menos", "Sin cambios", "30 % más"]);
  });
});

describe("copy", () => {
  const candidate = {
    key: "k",
    name: "Yerba Mate Amanda 1 kg",
    category: "",
    seasonCategory: null,
    everyDays: 35,
    dueOn: "2027-01-02",
    measureId: null,
    usual: 2,
  };

  it("gives the reason", () => {
    expect(reason(candidate)).toBe(
      "La comprás cada 35 días y te toca el 2 de enero. Solés llevar 2.",
    );
    expect(reason({ ...candidate, name: "Arroz", everyDays: 1 })).toMatch(
      /^Lo comprás todos los días/,
    );
    expect(reason({ ...candidate, name: "Fideos" })).toMatch(/^Los comprás/);
  });

  it("summarises a list of products", () => {
    const names = ["Leche entera", "Yerba", "Arroz", "Huevos"];
    expect(summary(names)).toBe("Leche, yerba, arroz y huevos.");
    expect(summary([...names, "Café"])).toBe("Leche, yerba, arroz y 2 más.");
    expect(summary(["Café"])).toBe("Café.");
  });

  it("takes the median", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
