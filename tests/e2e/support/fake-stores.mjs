/**
 * What the two stores answer during e2e runs, in their own JSON shapes. Tests
 * say what is on sale through `/__fake/stores`; give each test its own
 * barcodes, because the shelves are shared.
 */
import { readFileSync } from "node:fs";

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../../fixtures/stores/${name}.json`, import.meta.url), "utf8"));

/** `store:storeProductId` → { store, storeProductId, name, barcode, price } */
const shelves = new Map();

/** Puts products on sale or changes them. A `null` price takes one off. */
export function stock(products) {
  for (const product of products) {
    const key = `${product.store}:${product.storeProductId}`;
    if (product.price === null) shelves.delete(key);
    else shelves.set(key, product);
  }
}

/** `store:word` → status: searches containing the word fail in that store. */
const outages = new Map();

/** Breaks or restores one store, only for searches containing `word`. 403 is a refusal. */
export function setOutage({ store, word, down, status = 503 }) {
  if (down) outages.set(`${store}:${word.toLowerCase()}`, status);
  else outages.delete(`${store}:${word.toLowerCase()}`);
}

/** The status this store request should fail with, if any. `path` as in `storeResponse`. */
export function outageStatus(url, path) {
  const store = path.split("/")[2] === "www.dinoonline.com.ar" ? "dino" : "carrefour";
  const text = (url.searchParams.get("Ntt") ?? url.searchParams.get("ft") ?? "").toLowerCase();
  return [...outages].find(([outage]) => {
    const [broken, word] = outage.split(":");
    return broken === store && text.includes(word);
  })?.[1];
}

const onSale = (store) => [...shelves.values()].filter((product) => product.store === store);

const named = (product, text) => {
  const name = product.name.toLowerCase();
  return text
    .toLowerCase()
    .split(/\s+/)
    .every((word) => name.includes(word));
};

function dino(url) {
  const text = url.searchParams.get("Ntt") ?? "";
  const found = onSale("dino").filter((p) => p.barcode === text || named(p, text));
  const records = found.map((p) => ({
    attributes: {
      "product.displayName": [p.name],
      "sku.repositoryId": [p.storeProductId],
      "sku.activePrice": [String(p.price)],
      ...(p.barcode && { "product.ean": [p.barcode] }),
    },
  }));
  return {
    contents: [{ MainCategoryContentN: [{ "@type": "NeticelS_CategoryGridProd", records }] }],
  };
}

function carrefour(url) {
  const codes = url.searchParams.getAll("fq").map((fq) => fq.split(":")[1]);
  const text = url.searchParams.get("ft");
  return onSale("carrefour")
    .filter((p) => (text ? named(p, text) : codes.includes(p.barcode)))
    .map((p) => ({
      productName: p.name,
      categories: [],
      items: [
        {
          itemId: p.storeProductId,
          nameComplete: p.name,
          ean: p.barcode ?? "",
          sellers: [{ sellerId: "1", commertialOffer: { Price: p.price, AvailableQuantity: 10 } }],
        },
      ],
    }));
}

/** `path` is `/__stores/<host><store path>`. */
export function storeResponse(url, path) {
  const [, , host, ...rest] = path.split("/");
  const route = `/${rest.join("/")}`;
  if (host === "www.dinoonline.com.ar") return dino(url);
  if (route === "/api/sessions") return fixture("carrefour-session");
  if (route === "/api/checkout/pub/regions") return fixture("carrefour-regions");
  return carrefour(url);
}
