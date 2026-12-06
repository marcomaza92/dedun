import { describe, expect, it } from "vitest";
import { createCarrefourAdapter, parseCarrefourProducts } from "@/lib/stores/carrefour";
import { fakeFetch, fixture, json, segmentToken, type Call } from "./helpers";

const products = fixture<Array<Record<string, any>>>("carrefour-search.json");
const session = fixture<{ segmentToken: string }>("carrefour-session.json");
const regions = fixture("carrefour-regions.json");

/** A Carrefour that answers sessions, regions and searches from saved responses. */
function carrefour(
  overrides: {
    session?: unknown;
    sessionStatus?: number;
    regions?: unknown;
    search?: (call: Call) => Response;
    now?: () => number;
  } = {},
) {
  const stub = fakeFetch((call) => {
    if (call.url.endsWith("/api/sessions")) {
      return json(overrides.session ?? session, overrides.sessionStatus ?? 201);
    }
    if (call.url.includes("/api/checkout/pub/regions")) return json(overrides.regions ?? regions);
    return overrides.search ? overrides.search(call) : json(products, 206);
  });
  const adapter = createCarrefourAdapter({
    http: { fetch: stub.fetch, retries: 0 },
    now: overrides.now,
  });
  return { adapter, ...stub };
}

const searchCalls = (calls: Call[]) => calls.filter((c) => c.url.includes("products/search"));

describe("parseCarrefourProducts (saved response)", () => {
  const parsed = parseCarrefourProducts(products);
  const byName = (part: string) => {
    const found = parsed.find((p) => p.name.includes(part));
    if (!found) throw new Error(`fixture has no product matching ${part}`);
    return found;
  };

  it("maps the common fields", () => {
    expect(byName("Amanda")).toMatchObject({
      store: "carrefour",
      storeProductId: "3381",
      barcode: "7792710000175",
      brand: "Amanda",
      category: "Yerba",
      price: 4000,
      listPrice: null,
      soldByWeight: false,
      structuredSize: null,
      inStock: true,
      url: "https://www.carrefour.com.ar/yerba-mate-amanda-tradicional-1-kg/p",
    });
    expect(byName("Amanda").categories).toEqual(["Desayuno y merienda", "Yerba"]);
  });

  it("prices a weighed item per kilogram", () => {
    expect(byName("Banana")).toMatchObject({ soldByWeight: true, inStock: false });
  });

  it("keeps the list price apart when the store shows an offer", () => {
    const offer = structuredClone(products);
    offer[0].items[0].sellers[0].commertialOffer.ListPrice = 5069;
    expect(parseCarrefourProducts(offer)[0]).toMatchObject({ price: 4000, listPrice: 5069 });
  });

  it("skips products sold only by marketplace sellers", () => {
    const marketplace = structuredClone(products);
    marketplace[0].items[0].sellers[0].sellerId = "demelf394";
    expect(parseCarrefourProducts(marketplace)).toHaveLength(parsed.length - 1);
  });

  it("skips a price of zero instead of calling the product free", () => {
    const unpriced = structuredClone(products);
    unpriced[0].items[0].sellers[0].commertialOffer.Price = 0;
    expect(parseCarrefourProducts(unpriced).map((p) => p.name)).not.toContain(
      "Yerba mate Amanda tradicional 1 kg.",
    );
  });

  it("skips items that have no sellers at all", () => {
    const noSellers = structuredClone(products);
    delete noSellers[0].items[0].sellers;
    expect(parseCarrefourProducts(noSellers)).toHaveLength(parsed.length - 1);
  });

  it("drops an EAN that is not a barcode", () => {
    const odd = structuredClone(products);
    odd[0].items[0].ean = "n/a";
    expect(parseCarrefourProducts(odd)[0].barcode).toBeNull();
  });

  it("rejects a body that is not a list", () => {
    expect(() => parseCarrefourProducts({ error: true })).toThrowError(
      expect.objectContaining({ kind: "bad-response" }),
    );
  });
});

describe("carrefour region", () => {
  it("asks the sessions API for postcode 5000 and sends the segment on every search", async () => {
    const { adapter, calls } = carrefour();
    await adapter.search("yerba");

    expect(calls[0]).toMatchObject({ method: "POST", url: "https://www.carrefour.com.ar/api/sessions" });
    expect(JSON.parse(calls[0].body ?? "{}")).toEqual({
      public: { country: { value: "ARG" }, postalCode: { value: "5000" } },
    });
    expect(calls[1].url).toContain("/api/checkout/pub/regions?country=ARG&postalCode=5000");
    expect(searchCalls(calls)[0].headers.cookie).toBe(`vtex_segment=${session.segmentToken}`);
  });

  it("confirms the region from the segment and the checkout regions", async () => {
    const { adapter } = carrefour();
    const check = await adapter.checkRegion();
    expect(check.ok).toBe(true);
    expect(check.checks.map((c) => [c.name, c.ok])).toEqual([
      ["postal-code", true],
      ["country", true],
      ["coordinates", true],
      ["region-id", true],
      ["cordoba-store", true],
    ]);
    expect(check.checks.at(-1)?.detail).toContain("Hiper Córdoba Colón");
  });

  it("refuses to return prices when the segment is for another place", async () => {
    // Buenos Aires coordinates and postcode: wrong region must never produce prices.
    const wrong = {
      segmentToken: segmentToken({ zip: "1001", coordinates: "-58.38,-34.60", regionId: "OTHER" }),
    };
    const { adapter, calls } = carrefour({ session: wrong });

    await expect(adapter.search("yerba")).rejects.toMatchObject({
      kind: "region",
      store: "carrefour",
    });
    expect(searchCalls(calls)).toHaveLength(0);

    const check = await adapter.checkRegion();
    expect(check.ok).toBe(false);
    expect(check.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(
      expect.arrayContaining(["postal-code", "coordinates", "region-id"]),
    );
  });

  it("refuses when no Córdoba store is among the region's sellers", async () => {
    const noCordoba = structuredClone(regions) as Array<Record<string, any>>;
    noCordoba[0].sellers = [{ id: "carrefourar0042", name: "Hiper Merlo", logo: "" }];
    const { adapter } = carrefour({ regions: noCordoba });
    await expect(adapter.search("yerba")).rejects.toMatchObject({ kind: "region" });
  });

  it("refuses a segment token it cannot read", async () => {
    const { adapter } = carrefour({ session: { segmentToken: "%%%not-base64-json%%%" } });
    await expect(adapter.search("yerba")).rejects.toMatchObject({ kind: "region" });
  });

  it("reuses the region for later searches and renews it after six hours", async () => {
    let clock = 1_000_000;
    const { adapter, calls } = carrefour({ now: () => clock });

    await Promise.all([adapter.search("yerba"), adapter.search("harina")]);
    await adapter.search("leche");
    expect(calls.filter((c) => c.url.endsWith("/api/sessions"))).toHaveLength(1);

    clock += 6 * 60 * 60 * 1000 + 1;
    await adapter.search("leche");
    expect(calls.filter((c) => c.url.endsWith("/api/sessions"))).toHaveLength(2);
  });

  it("retries a failed region check after a minute, not after six hours", async () => {
    let clock = 1_000_000;
    const wrong = { segmentToken: segmentToken({ zip: "1001" }) };
    const { adapter, calls } = carrefour({ session: wrong, now: () => clock });

    await adapter.search("yerba").catch(() => {});
    await adapter.search("yerba").catch(() => {});
    expect(calls.filter((c) => c.url.endsWith("/api/sessions"))).toHaveLength(1);

    clock += 61_000;
    await adapter.search("yerba").catch(() => {});
    expect(calls.filter((c) => c.url.endsWith("/api/sessions"))).toHaveLength(2);
  });

  it("reports a blocked sessions API as blocked, and as a failed check", async () => {
    const { adapter } = carrefour({ sessionStatus: 403 });
    await expect(adapter.search("yerba")).rejects.toMatchObject({ kind: "blocked" });
    expect(await adapter.checkRegion()).toMatchObject({
      ok: false,
      checks: [{ name: "request", ok: false }],
    });
  });

  it("does not remember a failed session request", async () => {
    let fail = true;
    const stub = fakeFetch((call) => {
      if (call.url.endsWith("/api/sessions")) return fail ? json({}, 503) : json(session, 201);
      if (call.url.includes("/regions")) return json(regions);
      return json(products, 206);
    });
    const adapter = createCarrefourAdapter({ http: { fetch: stub.fetch, retries: 0 } });
    await expect(adapter.search("yerba")).rejects.toMatchObject({ kind: "unavailable" });
    fail = false;
    await expect(adapter.search("yerba")).resolves.toMatchObject({ store: "carrefour" });
  });
});

describe("carrefour search", () => {
  it("writes spaces as %20, never +", async () => {
    // VTEX answers a "+" in `ft` with a 400.
    const { adapter, calls } = carrefour();
    await adapter.search("harina leudante 1 kg");
    const url = searchCalls(calls)[0].url;
    expect(url).toContain("ft=harina%20leudante%201%20kg");
    expect(url).not.toContain("+");
  });

  it("encodes characters that would change the query", async () => {
    const { adapter, calls } = carrefour();
    await adapter.search("a&b=c ñ");
    expect(searchCalls(calls)[0].url).toContain("ft=a%26b%3Dc%20%C3%B1&");
  });

  it("asks for a page as large as the limit, at most 50", async () => {
    const { adapter, calls } = carrefour();
    await adapter.search("yerba", { limit: 5 });
    await adapter.search("yerba", { limit: 999 });
    await adapter.search("yerba");
    expect(searchCalls(calls).map((c) => /_to=(\d+)/.exec(c.url)?.[1])).toEqual(["4", "49", "11"]);
  });

  it("uses the best-seller order only when asked, and says which order it got", async () => {
    const { adapter, calls } = carrefour();
    const plain = await adapter.search("leche");
    const popular = await adapter.search("leche", { sort: "popular" });

    expect(plain.ranking).toBe("store-default");
    expect(popular.ranking).toBe("popular");
    expect(searchCalls(calls)[0].url).not.toContain("&O=");
    expect(searchCalls(calls)[1].url).toContain("&O=OrderByTopSaleDESC");
  });

  it("returns an empty list when the store has no match", async () => {
    const { adapter } = carrefour({ search: () => json([], 200) });
    await expect(adapter.search("zzzxqwyy")).resolves.toMatchObject({ products: [] });
  });

  it("rejects an empty search without any request", async () => {
    const { adapter, calls } = carrefour();
    await expect(adapter.search("  ")).rejects.toMatchObject({ kind: "invalid-input" });
    expect(calls).toHaveLength(0);
  });

  it("reports a 400 from the store as a bad response", async () => {
    const { adapter } = carrefour({ search: () => json("bad", 400) });
    await expect(adapter.search("yerba")).rejects.toMatchObject({ kind: "bad-response" });
  });
});

describe("carrefour barcode lookup", () => {
  const codes = [
    "7792710000175",
    "7792198006621",
    "2508844000005",
    "7793291011970",
    "7790070562180",
    "7799037060493",
    "7792180134516",
  ];

  it("looks up five barcodes per request", async () => {
    const { adapter, calls } = carrefour();
    await adapter.lookupBarcodes(codes);
    const lookups = searchCalls(calls);
    expect(lookups).toHaveLength(2);
    expect(lookups[0].url.match(/fq=alternateIds_Ean:\d+/g)).toHaveLength(5);
    expect(lookups[1].url.match(/fq=alternateIds_Ean:\d+/g)).toHaveLength(2);
  });

  it("keeps only the barcodes that were asked for", async () => {
    const { adapter } = carrefour();
    const result = await adapter.lookupBarcodes(["7792710000175"]);
    expect(result.products.map((p) => p.barcode)).toEqual(["7792710000175"]);
  });

  it("refuses anything that is not a barcode before touching the network", async () => {
    const { adapter, calls } = carrefour();
    await expect(adapter.lookupBarcodes(["779&fq=C:/1/"])).rejects.toMatchObject({
      kind: "invalid-input",
    });
    expect(calls).toHaveLength(0);
  });
});
