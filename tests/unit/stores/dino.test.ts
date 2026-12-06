import { describe, expect, it } from "vitest";
import { createDinoAdapter, parseDinoProducts } from "@/lib/stores/dino";
import { resolveProductSize } from "@/lib/measures";
import { StoreError } from "@/lib/stores/errors";
import { fakeFetch, fixture, json } from "./helpers";

const search = fixture<Record<string, unknown>>("dino-search.json");
const empty = fixture("dino-empty.json");

function adapterAnswering(body: unknown, status = 200) {
  const stub = fakeFetch(() => json(body, status));
  const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 0 } });
  return { adapter, ...stub };
}

describe("parseDinoProducts (saved response)", () => {
  const products = parseDinoProducts(search);
  const byName = (part: string) => {
    const found = products.find((p) => p.name.includes(part));
    if (!found) throw new Error(`fixture has no product matching ${part}`);
    return found;
  };

  it("reads every record", () => {
    expect(products).toHaveLength(6);
    expect(products.every((p) => p.store === "dino" && p.price > 0)).toBe(true);
  });

  it("maps the common fields", () => {
    expect(byName("DULCE DE LECHE ILOLAY")).toMatchObject({
      storeProductId: "2080303",
      barcode: "7790787153664",
      brand: "ILOLAY",
      category: "Dulce de Leche",
      price: 2690,
      listPrice: null,
      soldByWeight: false,
      inStock: true,
      imageUrl: "https://statics.dinoonline.com.ar/imagenes/medium_150x150/2080303_m.jpg",
      url: "https://www.dinoonline.com.ar/super/producto/p/_/A-2080303-2080303-s",
    });
  });

  it("drops the storefront root from the categories", () => {
    const categories = byName("DULCE DE LECHE ILOLAY").categories;
    expect(categories).toContain("Dulce de Leche");
    expect(categories).not.toContain("SuperMami");
  });

  it("passes the store's size fields on untouched", () => {
    // Rounded and sometimes wrong: the name decides, these are the fallback.
    expect(byName("ILOLAY").structuredSize).toEqual({
      contenidoTotal: "0.4",
      rangocapacidad: "De 251 a 500 Gr.",
    });
    expect(byName("NESTUM").structuredSize).toEqual({
      contenidoTotal: "0.23",
      rangocapacidad: "De 101 a 250 Gr.",
    });
  });

  it("gives sizes the way lib/measures reads them (name first, 225 g stays 225 g)", () => {
    const total = (part: string) => {
      const size = resolveProductSize({
        name: byName(part).name,
        structured: byName(part).structuredSize,
      });
      return size.status === "known" ? size.total : size;
    };
    expect(total("ILOLAY")).toEqual({ amount: 400, unit: "g" });
    expect(total("COCA COLA")).toEqual({ amount: 2500, unit: "ml" });
    expect(total("HUEVO")).toEqual({ amount: 12, unit: "unit" });
    expect(total("PAPEL HIGIENICO")).toEqual({ amount: 120, unit: "m" });
    // The store's own number says 0.23 kg; the name says 225 g.
    expect(total("NESTUM")).toEqual({ amount: 225, unit: "g" });
  });

  it("has no size fields when the store gives none", () => {
    const bare = structuredClone(search) as { contents: Array<Record<string, any>> };
    const record = bare.contents[0].MainCategoryContentN[1].records[0];
    delete record.records[0].attributes["product.contenidoTotal"];
    expect(parseDinoProducts(bare)[0].structuredSize).toBeNull();
  });

  it("prices a weighed item per kilogram, not per gram", () => {
    // The store lists 2.99 (a gram) in `activePrice` and 2990 per kg in the reference price.
    expect(byName("BANANA")).toMatchObject({ price: 2990, soldByWeight: true, brand: null });
  });

  it("skips records without a price instead of failing the search", () => {
    const broken = structuredClone(search) as { contents: Array<Record<string, any>> };
    const records = broken.contents[0].MainCategoryContentN[1].records;
    records[0].attributes["sku.activePrice"] = ["0.000000"];
    records[0].records[0].attributes["sku.activePrice"] = ["0.000000"];
    expect(parseDinoProducts(broken)).toHaveLength(5);
  });

  it("treats a page without a product grid as a changed site, not as no results", () => {
    expect(() => parseDinoProducts({ contents: [{ MainCategoryContentN: [] }] })).toThrowError(
      expect.objectContaining({ kind: "bad-response" }),
    );
    expect(() => parseDinoProducts("nope")).toThrowError(StoreError);
  });
});

describe("dino adapter", () => {
  it("searches the JSON endpoint with an encoded query and the page size", async () => {
    const { adapter, calls } = adapterAnswering(search);
    const result = await adapter.search("jabón  en polvo", { limit: 20 });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      "https://www.dinoonline.com.ar/super/categoria?format=json&Nrpp=20&Ntt=jab%C3%B3n%20en%20polvo",
    );
    expect(result).toMatchObject({
      store: "dino",
      ranking: "store-default",
      region: { postalCode: "5000" },
    });
    expect(result.products).toHaveLength(6);
  });

  it("sends a generic user agent that names no project", async () => {
    const { adapter, calls } = adapterAnswering(search);
    await adapter.search("leche");
    expect(calls[0].headers["user-agent"]).toMatch(/^Mozilla\/5\.0 \(compatible; PriceCheck/);
    expect(calls[0].headers["user-agent"].toLowerCase()).not.toContain("dedun");
  });

  it("returns an empty list, not an error, when nothing matches", async () => {
    const { adapter } = adapterAnswering(empty);
    await expect(adapter.search("zzzxqwyy")).resolves.toMatchObject({ products: [] });
  });

  it("ignores a popular sort because the store's best-seller order is just price order", async () => {
    const { adapter, calls } = adapterAnswering(search);
    expect(adapter.supportsPopularSort).toBe(false);
    const result = await adapter.search("leche", { sort: "popular" });
    expect(result.ranking).toBe("store-default");
    expect(calls[0].url).not.toContain("Ns=");
  });

  it("caps the page size and trims results to the limit", async () => {
    const { adapter, calls } = adapterAnswering(search);
    const result = await adapter.search("leche", { limit: 2 });
    expect(result.products).toHaveLength(2);
    await adapter.search("leche", { limit: 500 });
    expect(calls[1].url).toContain("Nrpp=50");
  });

  it("rejects an empty search without calling the store", async () => {
    const { adapter, calls } = adapterAnswering(search);
    await expect(adapter.search("   ")).rejects.toMatchObject({ kind: "invalid-input" });
    expect(calls).toHaveLength(0);
  });

  describe("barcode lookup", () => {
    it("makes one request per barcode and keeps only exact matches", async () => {
      const { adapter, calls } = adapterAnswering(search);
      const result = await adapter.lookupBarcodes(["7790787153664", "7790895005794"]);
      expect(calls).toHaveLength(2);
      expect(calls[0].url).toContain("Ntt=7790787153664");
      expect(result.products.map((p) => p.barcode)).toEqual(["7790787153664", "7790895005794"]);
    });

    it("leaves out barcodes the store does not sell", async () => {
      const { adapter } = adapterAnswering(empty);
      await expect(adapter.lookupBarcodes(["7790000000000"])).resolves.toMatchObject({
        products: [],
      });
    });

    it("refuses anything that is not a barcode before touching the network", async () => {
      const { adapter, calls } = adapterAnswering(search);
      await expect(adapter.lookupBarcodes(["7790787153664&Nr=x"])).rejects.toMatchObject({
        kind: "invalid-input",
      });
      expect(calls).toHaveLength(0);
    });
  });

  describe("failures are never mistaken for empty results", () => {
    it("reports a 403 as blocked", async () => {
      const { adapter } = adapterAnswering({}, 403);
      await expect(adapter.search("leche")).rejects.toMatchObject({ kind: "blocked", store: "dino" });
    });

    it("says what the refusal page says", async () => {
      const stub = fakeFetch(
        () => new Response("<html><head><title>Access Denied</title></head></html>", { status: 403 }),
      );
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 0 } });
      await expect(adapter.search("leche")).rejects.toThrow("dino refused the request (403): Access Denied");
    });

    it("reports a web page served with a 200 as blocked", async () => {
      const stub = fakeFetch(() => new Response("<html>Estamos trabajando en el sitio</html>"));
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 0 } });
      await expect(adapter.search("leche")).rejects.toMatchObject({ kind: "blocked" });
    });

    it("retries a 5xx once and then reports the store as unavailable", async () => {
      const stub = fakeFetch(() => json({}, 503));
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 1 } });
      await expect(adapter.search("leche")).rejects.toMatchObject({ kind: "unavailable" });
      expect(stub.calls).toHaveLength(2);
    });

    it("recovers when the retry works", async () => {
      let attempt = 0;
      const stub = fakeFetch(() => (attempt++ === 0 ? json({}, 502) : json(search)));
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 1 } });
      await expect(adapter.search("leche")).resolves.toMatchObject({ store: "dino" });
    });

    it("reports a network failure as unavailable", async () => {
      const stub = fakeFetch(() => {
        throw new TypeError("fetch failed");
      });
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 0 } });
      await expect(adapter.search("leche")).rejects.toMatchObject({ kind: "unavailable" });
    });

    it("reports a non-JSON body as a bad response", async () => {
      const stub = fakeFetch(() => new Response("not json at all"));
      const adapter = createDinoAdapter({ http: { fetch: stub.fetch, retries: 0 } });
      await expect(adapter.search("leche")).rejects.toMatchObject({ kind: "bad-response" });
    });
  });

  describe("region check", () => {
    it("passes while the storefront and its single price list are unchanged", async () => {
      const { adapter } = adapterAnswering(search);
      const check = await adapter.checkRegion();
      expect(check.ok).toBe(true);
      expect(check.checks.map((c) => c.name)).toEqual([
        "storefront",
        "single-price-list",
        "no-region-setting",
      ]);
    });

    it("fails when the site starts serving another price list", async () => {
      const changed = structuredClone(search) as { contents: Array<Record<string, any>> };
      for (const record of changed.contents[0].MainCategoryContentN[1].records) {
        record.records[0].attributes["product.priceListPair"] = ["salePrices_regionX"];
      }
      const { adapter } = adapterAnswering(changed);
      const check = await adapter.checkRegion();
      expect(check.ok).toBe(false);
      expect(check.checks.find((c) => c.name === "single-price-list")?.ok).toBe(false);
    });

    it("reports a failed request instead of throwing", async () => {
      const { adapter } = adapterAnswering({}, 403);
      const check = await adapter.checkRegion();
      expect(check).toMatchObject({ ok: false, checks: [{ name: "request", ok: false }] });
    });
  });
});
