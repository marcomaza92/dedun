import { StoreError } from "./errors";
import { fetchJson, type HttpOptions } from "./http";
import { clampLimit, first, isBarcode, isRecord, num, round2, str, type Json } from "./parse";
import {
  CORDOBA_CAPITAL,
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  type RegionCheck,
  type SearchOptions,
  type StoreAdapter,
  type StoreProduct,
  type StoreSearchResult,
} from "./types";

// Dino's online store is an Oracle ATG/Endeca site. `dinoonline.com.ar` and
// `supermami.com.ar` are the same storefront (same products and prices for the
// same search), so one adapter covers both. Adding `format=json` to a search
// URL returns the page as JSON.
//
// There is no region to set: the site has one price list for the online store
// and delivery or pickup is chosen at checkout. `checkRegion` therefore
// watches for that to change instead of setting anything.

const BASE_URL = "https://www.dinoonline.com.ar";
const GRID_TYPE = "NeticelS_CategoryGridProd";
const EXPECTED_SITE = "/superSite";
const EXPECTED_PRICE_LIST = "salePrices_listPrices";

export interface DinoOptions {
  http?: Pick<HttpOptions, "fetch" | "timeoutMs" | "retries">;
  now?: () => number;
}

function imageUrl(raw: unknown): string | null {
  const value = str(raw);
  if (value === undefined) return null;
  return value.startsWith("//") ? `https:${value}` : value;
}

function parseRecord(record: unknown): StoreProduct | undefined {
  if (!isRecord(record)) return undefined;
  const summary = isRecord(record.attributes) ? record.attributes : {};
  const nested = Array.isArray(record.records) ? record.records[0] : undefined;
  // The nested record carries the full attribute set; the outer one is a summary.
  const attrs: Json = {
    ...summary,
    ...(isRecord(nested) && isRecord(nested.attributes) ? nested.attributes : {}),
  };

  const name = str(first(attrs["product.displayName"]));
  const skuId =
    str(first(attrs["sku.repositoryId"])) ??
    str(first(attrs["product.repositoryId"]))?.replace(/^prod/, "");
  const sale = num(first(attrs["sku.activePrice"]));
  if (name === undefined || skuId === undefined || sale === undefined || sale <= 0) {
    return undefined;
  }

  const soldByWeight = str(first(attrs["product.pesable"])) === "Si";
  const reference = num(first(attrs["sku.precioUniReff"]));
  // A weighed item lists its price per gram; the reference price is per kilogram.
  const price = soldByWeight ? (reference && reference > 0 ? reference : sale * 1000) : sale;

  const ean = str(first(attrs["product.ean"]));
  const brand = str(first(attrs["product.brand"]));
  const category = str(first(attrs["product.category"]));
  const ancestors = Array.isArray(attrs["allAncestors.displayName"])
    ? attrs["allAncestors.displayName"].filter((v): v is string => typeof v === "string")
    : [];
  const availability = str(first(attrs["product.disponible"]));
  const contenidoTotal = str(first(attrs["product.contenidoTotal"]));
  const rangocapacidad = str(first(attrs["product.rangocapacidad"]));

  return {
    store: "dino",
    storeProductId: skuId,
    barcode: ean !== undefined && isBarcode(ean) ? ean : null,
    name,
    brand: brand === undefined || brand === "-" ? null : brand,
    category: category ?? null,
    // "SuperMami" is the storefront root, not a product category.
    categories: [...new Set([...(category ? [category] : []), ...ancestors])].filter(
      (c) => c !== "SuperMami",
    ),
    price: round2(price),
    // The search JSON has no "antes" price, though the website shows one for offers.
    listPrice: null,
    soldByWeight,
    // Passed on as is: `contenidoTotal` is rounded to two decimals and wrong on
    // some multipacks, so the size is decided in `@/lib/measures`, name first.
    structuredSize:
      contenidoTotal === undefined
        ? null
        : { contenidoTotal, rangocapacidad: rangocapacidad ?? null },
    inStock: availability === undefined ? null : availability === "Disponible",
    // The slug in the URL is ignored by the site; the SKU id is what counts.
    url: `${BASE_URL}/super/producto/p/_/A-${skuId}-${skuId}-s`,
    imageUrl: imageUrl(first(attrs["product.mediumImage.url"])),
  };
}

function gridOf(body: unknown): Json {
  const contents = isRecord(body) && Array.isArray(body.contents) ? body.contents[0] : undefined;
  const nodes =
    isRecord(contents) && Array.isArray(contents.MainCategoryContentN)
      ? contents.MainCategoryContentN
      : [];
  const grid = nodes.find((node): node is Json => isRecord(node) && node["@type"] === GRID_TYPE);
  if (!grid) {
    // A page without the product grid is a redirect or a redesign, not "no results".
    throw new StoreError("bad-response", "dino", "Dino search page has no product grid");
  }
  return grid;
}

export function parseDinoProducts(body: unknown): StoreProduct[] {
  const grid = gridOf(body);
  const records = Array.isArray(grid.records) ? grid.records : [];
  return records.map(parseRecord).filter((p): p is StoreProduct => p !== undefined);
}

function cleanQuery(query: string): string {
  const cleaned = query.replace(/\s+/g, " ").trim().slice(0, 100);
  if (cleaned === "") throw new StoreError("invalid-input", "dino", "The search text is empty");
  return cleaned;
}

export function createDinoAdapter(options: DinoOptions = {}): StoreAdapter {
  const now = options.now ?? Date.now;
  const region = CORDOBA_CAPITAL;

  async function searchJson(
    text: string,
    pageSize: number,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const { body } = await fetchJson(
      "dino",
      `${BASE_URL}/super/categoria?format=json&Nrpp=${pageSize}&Ntt=${encodeURIComponent(text)}`,
      {},
      { ...options.http, signal },
    );
    return body;
  }

  return {
    id: "dino",
    region,
    // Dino's best-seller sort (`product.totalVentas`) returns plain price order,
    // so it is not offered.
    supportsPopularSort: false,
    barcodesPerRequest: 1,

    async search(query, searchOptions: SearchOptions = {}) {
      const text = cleanQuery(query);
      const limit = clampLimit(searchOptions.limit, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT);
      const body = await searchJson(text, limit, searchOptions.signal);
      return {
        store: "dino",
        region,
        ranking: "store-default",
        products: parseDinoProducts(body).slice(0, limit),
        fetchedAt: new Date(now()).toISOString(),
      } satisfies StoreSearchResult;
    },

    async lookupBarcodes(barcodes, lookupOptions = {}) {
      const wanted = [...new Set(barcodes)];
      if (wanted.some((code) => !isBarcode(code))) {
        throw new StoreError("invalid-input", "dino", "A barcode must be 8 to 14 digits");
      }
      const found: StoreProduct[] = [];
      for (const code of wanted) {
        // Dino's combined barcode lookup returns nothing (PTS section 3): one request each.
        const body = await searchJson(code, 5, lookupOptions.signal);
        found.push(...parseDinoProducts(body).filter((p) => p.barcode === code));
      }
      return {
        store: "dino",
        region,
        ranking: "store-default",
        products: found,
        fetchedAt: new Date(now()).toISOString(),
      };
    },

    async checkRegion(checkOptions = {}): Promise<RegionCheck> {
      try {
        const body = await searchJson("leche", 1, checkOptions.signal);
        const grid = gridOf(body);
        const records = Array.isArray(grid.records) ? grid.records : [];
        const site = isRecord(body) && isRecord(body["endeca:siteState"])
          ? str(body["endeca:siteState"].siteId)
          : undefined;
        const lists = new Set(
          records.flatMap((record) => {
            const nested = isRecord(record) && Array.isArray(record.records) ? record.records[0] : undefined;
            const attrs = isRecord(nested) && isRecord(nested.attributes) ? nested.attributes : {};
            const list = str(first(attrs["product.priceListPair"]));
            return list === undefined ? [] : [list];
          }),
        );
        const checks = [
          {
            name: "storefront",
            ok: site === EXPECTED_SITE,
            detail: `siteId=${site ?? "missing"}`,
          },
          {
            name: "single-price-list",
            ok: lists.size === 1 && lists.has(EXPECTED_PRICE_LIST),
            detail: `priceListPair=${[...lists].join(",") || "missing"}`,
          },
          {
            // Informational: nothing to set. Kept so the report says so explicitly.
            name: "no-region-setting",
            ok: true,
            detail: "Dino has no region or branch setting for search; checkout picks delivery",
          },
        ];
        return { store: "dino", ok: checks.every((c) => c.ok), region, checks };
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        return {
          store: "dino",
          ok: false,
          region,
          checks: [{ name: "request", ok: false, detail }],
        };
      }
    },
  };
}
