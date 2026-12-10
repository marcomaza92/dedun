// Live spot check against the real stores. Not part of `pnpm test` or CI:
//   pnpm test:live
// It answers "do our prices match what each website shows for Córdoba?" and
// "do the adapters still understand the stores?". Run it before trusting a
// change to an adapter, and whenever a store looks different.
import { describe, expect, it } from "vitest";
import { createCarrefourAdapter } from "@/lib/stores/carrefour";
import { createDinoAdapter } from "@/lib/stores/dino";
import type { StoreProduct } from "@/lib/stores/types";

const UA = { "user-agent": "Mozilla/5.0 (compatible; PriceCheck/1.0)" };
const QUERIES = ["leche", "yerba", "harina", "aceite", "arroz", "fideos", "azúcar", "café", "galletitas", "jabón"];
const SAMPLE_SIZE = 20;

/** Two products per query, so the sample is spread over categories. */
async function sample(
  search: (query: string) => Promise<StoreProduct[]>,
  filter: (p: StoreProduct) => boolean = () => true,
): Promise<StoreProduct[]> {
  const picked: StoreProduct[] = [];
  for (const query of QUERIES) {
    picked.push(...(await search(query)).filter(filter).slice(0, 2));
  }
  return picked.slice(0, SAMPLE_SIZE);
}

async function inBatches<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let at = 0; at < items.length; at += size) {
    out.push(...(await Promise.all(items.slice(at, at + size).map(task))));
  }
  return out;
}

describe("carrefour against the website", () => {
  const adapter = createCarrefourAdapter();

  it("resolves postcode 5000 to Córdoba", async () => {
    const check = await adapter.checkRegion();
    console.log("carrefour region:", JSON.stringify(check.checks));
    expect(check.ok).toBe(true);
  });

  it("returns the price the product page shows for Córdoba", async () => {
    // What the website does when a visitor types 5000: ask the sessions API,
    // keep the segment cookie, then render the product page with it.
    const session = await fetch("https://www.carrefour.com.ar/api/sessions", {
      method: "POST",
      headers: { ...UA, "content-type": "application/json" },
      body: JSON.stringify({ public: { country: { value: "ARG" }, postalCode: { value: "5000" } } }),
    });
    const { segmentToken } = (await session.json()) as { segmentToken: string };

    const products = await sample(
      async (q) => (await adapter.search(q, { limit: 6 })).products,
      (p) => p.inStock === true && !p.soldByWeight,
    );
    expect(products.length).toBe(SAMPLE_SIZE);

    const rows = await inBatches(products, 4, async (product) => {
      const page = await (await fetch(product.url, { headers: { ...UA, cookie: `vtex_segment=${segmentToken}` } })).text();
      const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .map((m) => JSON.parse(m[1]) as Record<string, any>)
        .find((j) => j["@type"] === "Product");
      const offers = ld?.offers;
      const shown = Number(offers?.lowPrice ?? offers?.offers?.[0]?.price ?? offers?.price);
      return { name: product.name, adapter: product.price, website: shown };
    });

    console.table(rows);
    const mismatches = rows.filter((r) => r.adapter !== r.website);
    expect(mismatches).toEqual([]);
  });

  it("finds the same products by barcode", async () => {
    const found = (await adapter.search("yerba", { limit: 6 })).products.filter((p) => p.barcode);
    const barcodes = found.slice(0, 4).map((p) => p.barcode as string);
    const lookup = await adapter.lookupBarcodes(barcodes);
    for (const code of barcodes) {
      const a = found.find((p) => p.barcode === code);
      const b = lookup.products.find((p) => p.barcode === code);
      expect(b?.price).toBe(a?.price);
    }
  });

  it("orders by best sellers differently from the default order", async () => {
    const plain = (await adapter.search("leche", { limit: 8 })).products.map((p) => p.storeProductId);
    const popular = (await adapter.search("leche", { limit: 8, sort: "popular" })).products.map(
      (p) => p.storeProductId,
    );
    expect(popular).not.toEqual(plain);
  });
});

describe("dino against the website", () => {
  const adapter = createDinoAdapter();

  it("keeps the storefront and single price list the adapter relies on", async () => {
    const check = await adapter.checkRegion();
    console.log("dino region:", JSON.stringify(check.checks));
    expect(check.ok).toBe(true);
  });

  it("returns the price the website shows", async () => {
    const products = await sample(async (q) => (await adapter.search(q, { limit: 6 })).products, (p) => p.barcode !== null);
    expect(products.length).toBe(SAMPLE_SIZE);

    const rows = await inBatches(products, 4, async (product) => {
      // The website's own search page for the barcode lists one product.
      const html = await (
        await fetch(`https://www.dinoonline.com.ar/super/categoria?Ntt=${product.barcode}`, { headers: UA })
      ).text();
      const price = /class="precio-unidad">\s*<span>\s*\$([\d.,]+)/.exec(html)?.[1];
      const shown = price === undefined ? NaN : Number(price.replace(/,/g, ""));
      return { name: product.name, adapter: product.price, website: shown };
    });

    console.table(rows);
    expect(rows.filter((r) => r.adapter !== r.website)).toEqual([]);
  });

  it("is the same storefront as supermami.com.ar", async () => {
    const read = async (host: string) => {
      const response = await fetch(`https://${host}/super/categoria?format=json&Nrpp=12&Ntt=harina`, { headers: UA });
      const body = await response.json();
      const grid = body.contents[0].MainCategoryContentN.find((n: any) => n["@type"] === "NeticelS_CategoryGridProd");
      return grid.records.map((r: any) => [r.attributes["product.ean"][0], r.attributes["sku.activePrice"][0]]);
    };
    expect(await read("www.supermami.com.ar")).toEqual(await read("www.dinoonline.com.ar"));
  });

  it("looks up a barcode", async () => {
    const found = (await adapter.search("yerba", { limit: 6 })).products.find((p) => p.barcode);
    const lookup = await adapter.lookupBarcodes([found?.barcode as string]);
    expect(lookup.products.map((p) => p.price)).toEqual([found?.price]);
  });
});
