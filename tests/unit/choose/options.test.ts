import { describe, expect, it } from "vitest";
import {
  buildOptions,
  suggestions,
  wantedSize,
} from "@/app/(shopping)/lists/[id]/choose/_lib/options";
import type { StoreProduct } from "@/lib/stores/types";

let next = 0;
function product(
  name: string,
  price: number,
  extra: Partial<StoreProduct> = {},
): StoreProduct {
  next += 1;
  return {
    store: "dino",
    storeProductId: String(next),
    barcode: null,
    name,
    brand: name.split(" ")[1] ?? null,
    category: null,
    categories: [],
    price,
    listPrice: null,
    soldByWeight: false,
    structuredSize: null,
    inStock: true,
    url: "https://example.test",
    imageUrl: null,
    ...extra,
  };
}

const names = (options: { product: StoreProduct }[]) => options.map((o) => o.product.name);

const build = (products: StoreProduct[], extra: Partial<Parameters<typeof buildOptions>[0]> = {}) =>
  buildOptions({ query: "Yerba 1 kg", measure: null, products, bought: [], ...extra });

describe("popular", () => {
  it("takes turns between the stores, in each store's own order", () => {
    const { popular } = build([
      product("Yerba A 1 kg", 10),
      product("Yerba B 1 kg", 10),
      product("Yerba C 1 kg", 10, { store: "carrefour" }),
      product("Yerba D 1 kg", 10, { store: "carrefour" }),
    ]);
    expect(names(popular)).toEqual([
      "Yerba A 1 kg",
      "Yerba C 1 kg",
      "Yerba B 1 kg",
      "Yerba D 1 kg",
    ]);
  });

  it("puts what the user bought first, matched by barcode or name", () => {
    const { popular } = build(
      [
        product("Yerba A 1 kg", 10),
        product("Yerba B 1 kg", 10, { barcode: "7790000000001" }),
        product("Yerba C 1 kg", 10),
      ],
      {
        bought: [
          { name: "yerba c 1 kg", barcode: null },
          { name: "yerba c 1 kg", barcode: null },
          { name: "otra cosa", barcode: "7790000000001" },
        ],
      },
    );
    expect(names(popular)).toEqual(["Yerba C 1 kg", "Yerba B 1 kg", "Yerba A 1 kg"]);
    expect(popular.map((o) => o.timesBought)).toEqual([2, 1, 0]);
  });

  it("shows five brands, one product each", () => {
    const { popular } = build([
      product("Yerba A 1 kg", 10),
      product("Yerba A 500 g", 5),
      ...["B", "C", "D", "E", "F"].map((brand) => product(`Yerba ${brand} 1 kg`, 10)),
    ]);
    expect(popular.map((o) => o.product.brand)).toEqual(["A", "B", "C", "D", "E"]);
  });
});

describe("cheapest", () => {
  it("ranks five by price per kilo, not by shelf price", () => {
    const { cheapest, per } = build([
      product("Yerba A 1 kg", 6000),
      product("Yerba B 500 g", 2000),
      product("Yerba C 1 kg", 5000),
      product("Yerba D 1 kg", 7000),
      product("Yerba E 1 kg", 8000),
      product("Yerba F 1 kg", 9000),
    ]);
    expect(per).toBe("kg");
    expect(cheapest.map((o) => o.product.brand)).toEqual(["B", "C", "A", "D", "E"]);
  });

  it("leaves out unknown and incompatible sizes", () => {
    const { cheapest, popular } = build([
      product("Yerba A 1 kg", 6000),
      product("Yerba B", 1),
      product("Yerba C 1 lt", 1),
    ]);
    expect(names(cheapest)).toEqual(["Yerba A 1 kg"]);
    expect(popular).toHaveLength(3);
  });

  it("shows the same barcode once, at its lower price", () => {
    const barcode = "7790000000001";
    const { cheapest } = build([
      product("Yerba A 1 kg", 6000, { barcode }),
      product("Yerba A 1 kg", 5000, { barcode, store: "carrefour" }),
    ]);
    expect(cheapest.map((o) => o.product.store)).toEqual(["carrefour"]);
  });
});

describe("what counts as an option", () => {
  it("drops what is out of stock or only mentions the word", () => {
    const { popular } = build([
      product("Yerba A 1 kg", 10),
      product("Yerba B 1 kg", 10, { inStock: false }),
      product("Mate de madera", 10),
    ]);
    expect(names(popular)).toEqual(["Yerba A 1 kg"]);
  });

  it("keeps toys out of a search for eggs", () => {
    const { popular } = build(
      [
        product("Huevo sorpresa Juguete", 10, { categories: ["Juguetes"], store: "carrefour" }),
        product("Huevos Blancos 12 u", 10, { categories: ["Huevos"], store: "carrefour" }),
      ],
      { query: "huevos" },
    );
    expect(names(popular)).toEqual(["Huevos Blancos 12 u"]);
  });

  it("keeps everything when no name has the word", () => {
    const { popular } = build([product("Coca Cola 1.5 lt", 10)], { query: "gaseosa" });
    expect(popular).toHaveLength(1);
  });
});

describe("sizes", () => {
  const maple = { name: "Maple", kind: "fixed", amount: 30, baseUnit: "unit" } as const;
  const unit = { name: "Unidad", kind: "fixed", amount: 1, baseUnit: "unit" } as const;

  it("reads the size from the name, then from a fixed measure", () => {
    expect(wantedSize("Yerba 1 kg", maple)).toEqual({ amount: 1000, unit: "g" });
    expect(wantedSize("Huevos", maple)).toEqual({ amount: 30, unit: "unit" });
    expect(wantedSize("Yerba", unit)).toBeNull();
  });

  it("says when a product is another size", () => {
    const { popular } = build([product("Yerba A 1 kg", 10), product("Yerba B 500 g", 10)]);
    expect(popular.map((o) => o.otherSize)).toEqual([null, "500 g"]);
  });

  it("keeps the list's size when searching with other words", () => {
    const { popular } = build([product("Yerba B 500 g", 10)], {
      query: "yerba suave",
      itemName: "Yerba 1 kg",
    });
    expect(popular[0].otherSize).toBe("500 g");
  });
});

describe("suggestions", () => {
  it("offers the name without its size and the popular brands", () => {
    const options = build([product("Yerba Playadito 1 kg", 10)]);
    expect(suggestions("Yerba 1 kg", options)).toEqual(["yerba", "yerba Playadito"]);
  });
});
