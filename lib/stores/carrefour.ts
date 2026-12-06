import { StoreError } from "./errors";
import { fetchJson, type HttpOptions } from "./http";
import { clampLimit, isBarcode, isRecord, num, round2, str, type Json } from "./parse";
import {
  CORDOBA_CAPITAL,
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  type RegionCheck,
  type RegionCheckItem,
  type SearchOptions,
  type StoreAdapter,
  type StoreProduct,
  type StoreSearchResult,
} from "./types";

// Carrefour Argentina runs on VTEX. Prices depend on a region that travels in
// the `vtex_segment` cookie (PTS section 3: Amanda 1 kg is $5,069 without it
// and $4,000 for Córdoba). We ask the same sessions API the website calls when
// someone types a postcode, then check what it gave back before trusting it.

const BASE_URL = "https://www.carrefour.com.ar";
const SEGMENT_TTL_MS = 6 * 60 * 60 * 1000;
const FAILED_CHECK_TTL_MS = 60 * 1000;
/** VTEX answers at most 50 products per request (`_to` cannot pass 49). */
const BARCODES_PER_REQUEST = 5;
/** The store's own seller. Others are marketplace sellers (appliances, etc.). */
const CARREFOUR_SELLER_ID = "1";

// Rough box around Córdoba Capital. A segment resolved anywhere else fails the check.
const CORDOBA_BOX = { latMin: -31.55, latMax: -31.25, lonMin: -64.35, lonMax: -64.05 };

interface Segment {
  token: string;
  check: RegionCheck;
}

export interface CarrefourOptions {
  http?: Pick<HttpOptions, "fetch" | "timeoutMs" | "retries">;
  now?: () => number;
}

function decodeSegment(token: string): Json | undefined {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(token, "base64").toString("utf8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** `facets` looks like `zip-code=5000;country=ARG;coordinates=-64.19,-31.40;`. */
function parseFacets(facets: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof facets !== "string") return map;
  for (const part of facets.split(";")) {
    const at = part.indexOf("=");
    if (at > 0) map.set(part.slice(0, at), part.slice(at + 1));
  }
  return map;
}

function isInsideCordoba(coordinates: string | undefined): boolean {
  const [lon, lat] = (coordinates ?? "").split(",").map(Number);
  if (lon === undefined || lat === undefined || Number.isNaN(lon) || Number.isNaN(lat)) {
    return false;
  }
  return (
    lat >= CORDOBA_BOX.latMin &&
    lat <= CORDOBA_BOX.latMax &&
    lon >= CORDOBA_BOX.lonMin &&
    lon <= CORDOBA_BOX.lonMax
  );
}

function buildRegionChecks(
  segment: Json | undefined,
  regions: unknown,
  postalCode: string,
): RegionCheckItem[] {
  if (!segment) {
    return [{ name: "segment", ok: false, detail: "The segment token could not be decoded" }];
  }
  const facets = parseFacets(segment.facets);
  const regionId = str(segment.regionId);
  const region = Array.isArray(regions)
    ? regions.find((entry): entry is Json => isRecord(entry) && entry.id === regionId)
    : undefined;
  const sellerNames = (Array.isArray(region?.sellers) ? region.sellers : [])
    .map((seller) => (isRecord(seller) ? str(seller.name) : undefined))
    .filter((name): name is string => name !== undefined);
  const cordobaSellers = sellerNames.filter((name) => /c[oó]rdoba/i.test(name));

  return [
    {
      name: "postal-code",
      ok: facets.get("zip-code") === postalCode,
      detail: `zip-code=${facets.get("zip-code") ?? "missing"}`,
    },
    {
      name: "country",
      ok: facets.get("country") === "ARG",
      detail: `country=${facets.get("country") ?? "missing"}`,
    },
    {
      name: "coordinates",
      ok: isInsideCordoba(facets.get("coordinates")),
      detail: `coordinates=${facets.get("coordinates") ?? "missing"}`,
    },
    {
      name: "region-id",
      ok: regionId !== undefined && region !== undefined,
      detail: region
        ? "The segment region matches the checkout region for the postcode"
        : "The segment region is not the one the checkout API lists for the postcode",
    },
    {
      // The region's seller list also names stores outside Córdoba (PTS section 3),
      // so a Córdoba store being present is necessary, not sufficient. The live
      // check compares prices against the product page to close the gap.
      name: "cordoba-store",
      ok: cordobaSellers.length > 0,
      detail:
        cordobaSellers.length > 0
          ? `${cordobaSellers.join(", ")} (${sellerNames.length} sellers in the region)`
          : "No Córdoba store among the region's sellers",
    },
  ];
}

function categoryNames(raw: unknown): { category: string | null; categories: string[] } {
  const paths = Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : [];
  const names = new Set<string>();
  for (const path of paths) {
    for (const name of path.split("/")) {
      if (name.trim() !== "") names.add(name.trim());
    }
  }
  // VTEX lists the deepest path first.
  const deepest = (paths[0] ?? "").split("/").filter((name) => name.trim() !== "");
  return { category: deepest.at(-1)?.trim() ?? null, categories: [...names] };
}

function parseSku(product: Json, item: Json): StoreProduct | undefined {
  const sellers = Array.isArray(item.sellers) ? item.sellers : [];
  const seller = sellers.find((s): s is Json => isRecord(s) && s.sellerId === CARREFOUR_SELLER_ID);
  const offer = seller && isRecord(seller.commertialOffer) ? seller.commertialOffer : undefined;
  const price = num(offer?.Price);
  // Price 0 means the store has no price for this region; it is not a free product.
  if (offer === undefined || price === undefined || price <= 0) return undefined;

  const name = str(item.nameComplete) ?? str(item.name) ?? str(product.productName);
  const itemId = str(item.itemId);
  if (name === undefined || itemId === undefined) return undefined;

  const listPrice = num(offer.ListPrice);
  const ean = str(item.ean);
  const soldByWeight = item.measurementUnit === "kg";
  const stock = num(offer.AvailableQuantity);
  const firstImage = Array.isArray(item.images) ? item.images[0] : undefined;
  const link = str(product.link) ?? `${BASE_URL}/${str(product.linkText) ?? itemId}/p`;
  const { category, categories } = categoryNames(product.categories);

  return {
    store: "carrefour",
    storeProductId: itemId,
    barcode: ean !== undefined && isBarcode(ean) ? ean : null,
    name,
    brand: str(product.brand) ?? null,
    category,
    categories,
    price: round2(price),
    listPrice: listPrice !== undefined && listPrice > price ? round2(listPrice) : null,
    soldByWeight,
    structuredSize: null,
    inStock: stock === undefined ? null : stock > 0,
    url: link,
    imageUrl: isRecord(firstImage) ? (str(firstImage.imageUrl) ?? null) : null,
  };
}

export function parseCarrefourProducts(body: unknown): StoreProduct[] {
  if (!Array.isArray(body)) {
    throw new StoreError("bad-response", "carrefour", "Carrefour search did not return a list");
  }
  const products: StoreProduct[] = [];
  for (const product of body) {
    if (!isRecord(product) || !Array.isArray(product.items)) continue;
    for (const item of product.items) {
      if (!isRecord(item)) continue;
      const parsed = parseSku(product, item);
      if (parsed) products.push(parsed);
    }
  }
  return products;
}

function cleanQuery(query: string): string {
  const cleaned = query.replace(/\s+/g, " ").trim().slice(0, 100);
  if (cleaned === "") {
    throw new StoreError("invalid-input", "carrefour", "The search text is empty");
  }
  return cleaned;
}

export function createCarrefourAdapter(options: CarrefourOptions = {}): StoreAdapter {
  const now = options.now ?? Date.now;
  const region = CORDOBA_CAPITAL;
  let cached: { promise: Promise<Segment>; expiresAt: number } | null = null;

  // The segment is shared by every search, so it is never tied to one caller's
  // abort signal; the request timeout still applies.
  async function loadSegment(): Promise<Segment> {
    const http = { ...options.http };
    const session = await fetchJson(
      "carrefour",
      `${BASE_URL}/api/sessions`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          public: { country: { value: "ARG" }, postalCode: { value: region.postalCode } },
        }),
      },
      http,
    );
    const token = isRecord(session.body) ? str(session.body.segmentToken) : undefined;
    if (token === undefined) {
      throw new StoreError("bad-response", "carrefour", "The sessions API gave no segment token");
    }
    const regions = await fetchJson(
      "carrefour",
      `${BASE_URL}/api/checkout/pub/regions?country=ARG&postalCode=${region.postalCode}`,
      {},
      http,
    );
    const checks = buildRegionChecks(decodeSegment(token), regions.body, region.postalCode);
    return {
      token,
      check: { store: "carrefour", ok: checks.every((c) => c.ok), region, checks },
    };
  }

  async function getSegment(): Promise<Segment> {
    if (cached && cached.expiresAt > now()) return cached.promise;
    const promise = loadSegment();
    // Cache the promise so concurrent searches share one session request.
    const entry = { promise, expiresAt: now() + SEGMENT_TTL_MS };
    cached = entry;
    try {
      const segment = await promise;
      // A failed check is retried soon; a good one is kept for hours.
      if (!segment.check.ok) entry.expiresAt = now() + FAILED_CHECK_TTL_MS;
      return segment;
    } catch (error) {
      if (cached === entry) cached = null;
      throw error;
    }
  }

  async function confirmedSegment(): Promise<Segment> {
    const segment = await getSegment();
    if (!segment.check.ok) {
      const failed = segment.check.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`);
      throw new StoreError(
        "region",
        "carrefour",
        `Carrefour prices could not be confirmed for ${region.label} (${failed.join("; ")})`,
      );
    }
    return segment;
  }

  async function request(path: string, signal?: AbortSignal): Promise<StoreProduct[]> {
    const segment = await confirmedSegment();
    const { body } = await fetchJson(
      "carrefour",
      `${BASE_URL}${path}`,
      { headers: { cookie: `vtex_segment=${segment.token}` } },
      { ...options.http, signal },
    );
    return parseCarrefourProducts(body);
  }

  return {
    id: "carrefour",
    region,
    supportsPopularSort: true,
    barcodesPerRequest: BARCODES_PER_REQUEST,

    async search(query, searchOptions: SearchOptions = {}) {
      const text = cleanQuery(query);
      const limit = clampLimit(searchOptions.limit, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT);
      const popular = searchOptions.sort === "popular";
      // encodeURIComponent writes a space as %20. VTEX rejects "+" with a 400,
      // which is what URLSearchParams would produce.
      const path =
        `/api/catalog_system/pub/products/search?ft=${encodeURIComponent(text)}` +
        `&_from=0&_to=${limit - 1}` +
        (popular ? "&O=OrderByTopSaleDESC" : "");
      const products = await request(path, searchOptions.signal);
      return {
        store: "carrefour",
        region,
        ranking: popular ? "popular" : "store-default",
        products,
        fetchedAt: new Date(now()).toISOString(),
      } satisfies StoreSearchResult;
    },

    async lookupBarcodes(barcodes, lookupOptions = {}) {
      const wanted = [...new Set(barcodes)];
      const invalid = wanted.filter((code) => !isBarcode(code));
      if (invalid.length > 0) {
        throw new StoreError("invalid-input", "carrefour", "A barcode must be 8 to 14 digits");
      }
      const found: StoreProduct[] = [];
      for (let at = 0; at < wanted.length; at += BARCODES_PER_REQUEST) {
        const batch = wanted.slice(at, at + BARCODES_PER_REQUEST);
        const path =
          `/api/catalog_system/pub/products/search?` +
          batch.map((code) => `fq=alternateIds_Ean:${code}`).join("&") +
          `&_from=0&_to=${MAX_SEARCH_LIMIT - 1}`;
        const products = await request(path, lookupOptions.signal);
        // A product can hold other SKUs; keep only the barcodes that were asked for.
        found.push(...products.filter((p) => p.barcode !== null && batch.includes(p.barcode)));
      }
      return {
        store: "carrefour",
        region,
        ranking: "store-default",
        products: found,
        fetchedAt: new Date(now()).toISOString(),
      };
    },

    async checkRegion() {
      try {
        return (await getSegment()).check;
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        return {
          store: "carrefour",
          ok: false,
          region,
          checks: [{ name: "request", ok: false, detail }],
        };
      }
    },
  };
}
