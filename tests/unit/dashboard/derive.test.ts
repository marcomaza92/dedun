import { describe, expect, it } from "vitest";
import {
  currentPrices,
  months,
  priceChanges,
  savingTips,
  spending,
  topProducts,
} from "@/app/(shopping)/dashboard/_lib/derive";
import type {
  ActivityEvent,
  Price,
  Product,
  Purchase,
  PurchaseLine,
} from "@/app/(shopping)/dashboard/_lib/model";
import type { StoreId } from "@/lib/stores/types";

// Every expected figure here was worked out by hand; the sums are in comments.

const NOW = new Date("2026-12-10T15:00:00Z");

const price = (store: StoreId, amount: number, day: string, more: Partial<Price> = {}): Price => ({
  store,
  price: amount,
  fetchedAt: `${day}T12:00:00Z`,
  soldByWeight: false,
  inStock: true,
  ...more,
});

const product = (id: string, more: Partial<Product> = {}): Product => ({
  id,
  name: id,
  brand: null,
  category: null,
  content: null,
  prices: [],
  ...more,
});

const catalog = (...list: Product[]) => new Map(list.map((p) => [p.id, p]));

const event = (productId: string, kind: ActivityEvent["kind"], day = "2026-12-01") => ({
  productId,
  kind,
  occurredAt: `${day}T12:00:00Z`,
});

const line = (more: Partial<PurchaseLine> & { name: string }): PurchaseLine => ({
  measureId: null,
  productId: null,
  category: null,
  quantity: 1,
  unitPrice: null,
  ...more,
});

const purchase = (
  lines: PurchaseLine[],
  store: StoreId | null = "carrefour",
  date = "2026-12-05",
): Purchase => ({ store, date, createdAt: `${date}T12:00:00Z`, lines });

describe("months", () => {
  it("follows Córdoba's calendar, across a new year", () => {
    expect(months(NOW)).toEqual({ current: "2026-12", previous: "2026-11" });
    // 01:00 UTC on 1 January is still 31 December in Córdoba.
    expect(months(new Date("2027-01-01T01:00:00Z"))).toEqual({
      current: "2026-12",
      previous: "2026-11",
    });
    expect(months(new Date("2027-01-15T12:00:00Z"))).toEqual({
      current: "2027-01",
      previous: "2026-12",
    });
  });
});

describe("top five", () => {
  it("scores 3 per purchase, 2 per choice and 1 per addition, keeping five", () => {
    const events = [
      event("a", "added"), // 1
      event("b", "selected"), // 2
      event("c", "purchased"), // 3
      event("d", "purchased"),
      event("d", "added"), // 4
      event("e", "purchased"),
      event("e", "selected"), // 5
      event("f", "purchased"),
      event("f", "purchased"), // 6
    ];
    expect(topProducts(events, NOW)).toEqual(["f", "e", "d", "c", "b"]);
  });

  it("forgets what happened more than 90 days ago", () => {
    const events = [event("old", "purchased", "2026-09-01"), event("new", "added", "2026-09-15")];
    expect(topProducts(events, NOW)).toEqual(["new"]);
  });
});

describe("price changes", () => {
  const events = [event("yerba", "purchased")];

  it("compares this month's latest price with last month's last one", () => {
    const yerba = product("yerba", {
      prices: [
        price("carrefour", 3500, "2026-11-02"),
        price("carrefour", 3700, "2026-11-28"),
        price("carrefour", 3900, "2026-12-02"),
        price("carrefour", 4000, "2026-12-09"),
        price("carrefour", 1000, "2026-10-30"),
      ],
    });
    expect(priceChanges(events, [], catalog(yerba), NOW)).toEqual({
      month: "diciembre",
      previousMonth: "noviembre",
      rows: [{ productId: "yerba", name: "yerba", store: "carrefour", before: 3700, now: 4000 }],
    });
  });

  it("never compares one store with another", () => {
    const yerba = product("yerba", {
      prices: [price("dino", 3700, "2026-11-28"), price("carrefour", 4000, "2026-12-09")],
    });
    expect(priceChanges(events, [], catalog(yerba), NOW).rows).toEqual([]);
  });

  it("uses the store the product was last bought in, else the cheaper one", () => {
    const yerba = product("yerba", {
      prices: [
        price("dino", 3000, "2026-11-28"),
        price("dino", 3100, "2026-12-09"),
        price("carrefour", 3700, "2026-11-28"),
        price("carrefour", 4000, "2026-12-09"),
      ],
    });
    const bought = purchase([line({ name: "yerba", productId: "yerba" })], "carrefour");
    expect(priceChanges(events, [bought], catalog(yerba), NOW).rows[0].store).toBe("carrefour");
    expect(priceChanges(events, [], catalog(yerba), NOW).rows[0].store).toBe("dino");
  });
});

describe("most expensive", () => {
  const cafe = product("cafe", {
    name: "Café La Virginia 500 g",
    category: "Almacén",
    content: { amount: 500, unit: "g" },
  });
  const leche = product("leche", { name: "Leche 1 l", content: { amount: 1000, unit: "ml" } });

  it("adds up quantity times price, by product and by category", () => {
    const result = spending(
      [
        purchase([
          line({ name: "café", productId: "cafe", quantity: 2, unitPrice: 7890 }),
          line({ name: "leche", productId: "leche", quantity: 6, unitPrice: 1650, category: "Lácteos" }),
          line({ name: "Arroz Gallo 1 kg", quantity: 2, unitPrice: 2590, category: "almacén" }),
          line({ name: "Pan", unitPrice: null }),
        ]),
        purchase(
          [line({ name: "café", productId: "cafe", quantity: 1, unitPrice: 7890 })],
          "carrefour",
          "2026-11-05",
        ),
      ],
      catalog(cafe, leche),
    )!;

    // café 3 × 7890 = 23670; leche 6 × 1650 = 9900; arroz 2 × 2590 = 5180.
    expect(result.products.map((p) => [p.name, p.total])).toEqual([
      ["Café La Virginia 500 g", 23670],
      ["Leche 1 l", 9900],
      ["Arroz Gallo 1 kg", 5180],
    ]);
    // Almacén 23670 + 5180 = 28850; Lácteos 9900.
    expect(result.categories.map((c) => [c.name, c.total])).toEqual([
      ["Almacén", 28850],
      ["Lácteos", 9900],
    ]);
    expect(result.categories[1].share).toBeCloseTo(9900 / 28850);
    // 7890 for 500 g is 15780 a kilo. Milk is sold by the litre.
    expect(result.perKilo.map((p) => [p.name, p.price])).toEqual([
      ["Café La Virginia 500 g", 15780],
      ["Arroz Gallo 1 kg", 2590],
    ]);
  });

  it("has nothing to say without a priced purchase", () => {
    expect(spending([], new Map())).toBeNull();
    expect(spending([purchase([line({ name: "Pan" })])], new Map())).toBeNull();
  });
});

describe("current prices", () => {
  it("ignores a price older than 30 days or a store without stock", () => {
    const yerba = product("yerba", {
      prices: [
        price("dino", 3000, "2026-10-01"),
        price("carrefour", 4000, "2026-12-01"),
        price("carrefour", 4100, "2026-12-09", { inStock: false }),
      ],
    });
    expect([...currentPrices(yerba, NOW).keys()]).toEqual([]);
  });
});

describe("cheaper next time", () => {
  const both = (dino: number, carrefour: number) => [
    price("dino", dino, "2026-12-08"),
    price("carrefour", carrefour, "2026-12-08"),
  ];

  it("says nothing without a priced purchase", () => {
    expect(savingTips([], new Map(), NOW)).toBeNull();
  });

  it("is empty when there is nothing cheaper", () => {
    const yerba = product("yerba", { prices: both(4200, 4000) });
    const bought = purchase([line({ name: "yerba", productId: "yerba", unitPrice: 4000 })]);
    expect(savingTips([bought], catalog(yerba), NOW)).toEqual([]);
  });

  it("suggests splitting the last purchase and the cheaper store", () => {
    const products = catalog(
      product("yerba", { prices: both(3680, 4000) }),
      product("leche", { prices: both(1800, 1650) }),
      product("arroz", { prices: both(2000, 2590) }),
    );
    const bought = purchase([
      line({ name: "yerba", productId: "yerba", quantity: 1, unitPrice: 4000 }),
      line({ name: "leche", productId: "leche", quantity: 4, unitPrice: 1650 }),
      line({ name: "arroz", productId: "arroz", quantity: 1, unitPrice: 2590 }),
    ]);
    // Dino: 3680 + 4×1800 + 2000 = 12880. Carrefour: 4000 + 4×1650 + 2590 = 13190.
    // Split: 3680 + 4×1650 + 2000 = 12280, which saves 600 against Dino.
    expect(savingTips([bought], products, NOW)).toEqual([
      { kind: "split", saving: 600 },
      {
        kind: "store",
        name: "arroz",
        cheaper: { store: "dino", price: 2000 },
        usual: { store: "carrefour", price: 2590 },
        saving: 590,
      },
    ]);
  });

  it("suggests another brand with a lower price per kilo in the same category", () => {
    const kilo = { amount: 1000, unit: "g" } as const;
    const at = (amount: number) => [price("carrefour", amount, "2026-12-08")];
    const products = catalog(
      product("gallo", { brand: "Gallo", category: "Arroz", content: kilo, prices: at(2590) }),
      product("ala", { brand: "Molinos Ala", category: "Arroz", content: kilo, prices: at(2190) }),
      product("fideos", { brand: "Otra", category: "Fideos", content: kilo, prices: at(900) }),
    );
    const bought = purchase([line({ name: "arroz", productId: "gallo", unitPrice: 2590 })]);
    expect(savingTips([bought], products, NOW)).toEqual([
      {
        kind: "brand",
        category: "Arroz",
        name: "ala",
        unitPrice: { price: 2190, per: "kg" },
        than: { price: 2590, brand: "Gallo" },
        saving: 400,
      },
    ]);
  });

  it("suggests a larger size of the same brand with a lower unit price", () => {
    const at = (amount: number) => [price("carrefour", amount, "2026-12-08")];
    const detergent = (id: string, ml: number, amount: number) =>
      product(id, {
        brand: "Magistral",
        category: "Detergentes",
        content: { amount: ml, unit: "ml" },
        prices: at(amount),
      });
    const bought = purchase([line({ name: "detergente", productId: "chico", unitPrice: 1950 })]);
    // 1950 / 0.3 l = 6500 a litre; 3600 / 0.75 l = 4800 a litre.
    expect(
      savingTips([bought], catalog(detergent("chico", 300, 1950), detergent("grande", 750, 3600)), NOW),
    ).toEqual([
      {
        kind: "size",
        name: "grande",
        unitPrice: { price: 4800, per: "l" },
        than: { price: 6500, size: { amount: 300, unit: "ml" } },
        saving: 1700,
      },
    ]);
  });

  it("gives no tips about what was bought long ago", () => {
    const yerba = product("yerba", { prices: both(3680, 4000) });
    const bought = purchase(
      [line({ name: "yerba", productId: "yerba", unitPrice: 4000 })],
      "carrefour",
      "2026-06-01",
    );
    expect(savingTips([bought], catalog(yerba), NOW)).toEqual([]);
  });
});
