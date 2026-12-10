import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDinoProducts } from "@/lib/stores/dino";
import { MAX_BATCH, MAX_PRODUCTS_PER_LOOKUP, parseProduct, parseQueue, parseResults } from "@/lib/sync/protocol";
import { dinoProduct } from "./helpers";

const byName = (term = "yerba mate", products: unknown[] = [dinoProduct()]) => ({
  kind: "name",
  term,
  products,
});

describe("parseResults", () => {
  it("accepts a name and a barcode, found or not", () => {
    const results = [
      byName(),
      byName("algo raro", []),
      { kind: "barcode", term: "7790000000001", products: [dinoProduct()] },
    ];
    expect(parseResults({ results })).toEqual(results);
  });

  it("accepts what the adapter reads from a real Dino answer", () => {
    const fixture = JSON.parse(readFileSync("tests/fixtures/stores/dino-search.json", "utf8"));
    const products = parseDinoProducts(fixture).slice(0, MAX_PRODUCTS_PER_LOOKUP);
    expect(products.length).toBeGreaterThan(0);
    expect(parseResults({ results: [byName("leche", products)] })?.[0].products).toHaveLength(
      products.length,
    );
  });

  it("stores a typed name the way it is looked up", () => {
    expect(parseResults({ results: [byName("  Yerba   MATE ")] })?.[0].term).toBe("yerba mate");
  });

  it.each([
    ["not an object", null],
    ["no results", {}],
    ["an empty batch", { results: [] }],
    ["too big a batch", { results: Array.from({ length: MAX_BATCH + 1 }, (_, i) => byName(`p ${i}`)) }],
    ["the same lookup twice", { results: [byName("yerba"), byName("Yerba")] }],
    ["an unknown kind", { results: [{ ...byName(), kind: "url" }] }],
    ["an empty name", { results: [byName("   ")] }],
    ["a name that is too long", { results: [byName("a".repeat(201))] }],
    ["a barcode with letters", { results: [{ kind: "barcode", term: "abc12345", products: [] }] }],
    [
      "a product with another barcode",
      { results: [{ kind: "barcode", term: "7790000000002", products: [dinoProduct()] }] },
    ],
    [
      "too many products",
      { results: [byName("yerba", Array.from({ length: MAX_PRODUCTS_PER_LOOKUP + 1 }, () => dinoProduct()))] },
    ],
    ["one bad product among good ones", { results: [byName(), byName("arroz", [{}])] }],
  ])("refuses %s", (_, body) => {
    expect(parseResults(body)).toBeNull();
  });
});

describe("parseProduct", () => {
  it.each([
    ["another store", { store: "carrefour" }],
    ["no id", { storeProductId: "" }],
    ["a barcode with letters", { barcode: "77900x" }],
    ["no name", { name: " " }],
    ["a price of zero", { price: 0 }],
    ["a price that rounds to zero", { price: 0.001 }],
    ["a price as text", { price: "100" }],
    ["a price too big for the database", { price: 1e12 }],
    ["a negative list price", { listPrice: -1 }],
    ["categories that are not text", { categories: [1] }],
    ["a link to another site", { url: "https://evil.example/" }],
    ["a script link", { url: "javascript:alert(1)" }],
    ["a size of the wrong shape", { structuredSize: "1 kg" }],
  ])("refuses %s", (_, over) => {
    expect(parseProduct({ ...dinoProduct(), ...over })).toBeNull();
  });

  it("keeps only the known fields and rounds to cents", () => {
    const parsed = parseProduct({ ...dinoProduct({ price: 10.005001 }), ownerId: "x" });
    expect(parsed).toEqual(dinoProduct({ price: 10.01 }));
  });

  it("drops a picture it cannot trust and keeps the price", () => {
    expect(parseProduct(dinoProduct({ imageUrl: "/relative.jpg" }))).toEqual(
      dinoProduct({ imageUrl: null }),
    );
  });
});

describe("parseQueue", () => {
  it("keeps names and well-formed barcodes", () => {
    expect(parseQueue({ names: ["yerba", ""], barcodes: ["7790000000001", "x"] })).toEqual({
      names: ["yerba"],
      barcodes: ["7790000000001"],
    });
  });

  it("refuses another shape", () => {
    expect(parseQueue({ error: "failed" })).toBeNull();
  });
});
