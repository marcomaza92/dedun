# Store adapters (Dino, Carrefour)

Server-only code that prices a product in Dino and Carrefour for **Córdoba Capital (postcode 5000)** and returns one common `StoreProduct` shape. It does not parse sizes: pass `name` and `structuredSize` to `resolveProductSize` from `lib/measures`. Never import it from a client component: both stores send no CORS headers, and the per-user limit needs a trusted user id.

```ts
import { getStoreService } from "@/lib/stores";

// In a server action or route handler, after checking the session:
const outcomes = await getStoreService().search(user.id, "yerba mate 1 kg", { sort: "popular" });
for (const outcome of outcomes) {
  if (outcome.status === "ok") use(outcome.result.products);
  else showPriceUnavailable(outcome.store, outcome.error.kind); // never show it as "no results"
}
```

- `search(userId, query)` costs 1 of the user's limit; `lookupBarcodes(userId, codes)` costs 1 per barcode.
- One store failing does not hide the other: each store has its own outcome.
- Limit: 600 per user per hour (`DEFAULT_USER_LIMIT`), at most 4 requests in flight per store. The count is shared across serverless instances through the `take_store_searches` function (migration `20261206131000_store_search_quota.sql`). Until it is applied, or if it fails, each instance limits on its own.

## What each store does

| | Dino | Carrefour |
|---|---|---|
| Source | Endeca site, `…/super/categoria?format=json&Ntt=<q>` | VTEX `/api/catalog_system/pub/products/search` |
| Hosts | `dinoonline.com.ar` and `supermami.com.ar` are one storefront (same products and prices); one adapter | `carrefour.com.ar` |
| Region | None to set: one price list (`salePrices_listPrices`); delivery or pickup is chosen at checkout. `checkRegion` watches that stays true | `vtex_segment` cookie from `POST /api/sessions` with postcode 5000. Checked before any price is returned (see below) |
| Barcode lookup | One request per barcode (`Ntt=<ean>`) | Five per request (`fq=alternateIds_Ean:…`) |
| "Popular" order | Not available: its best-seller sort returns price order | `O=OrderByTopSaleDESC` gives a real, different order |
| List (before-offer) price | Not in the JSON (the HTML shows it) → `listPrice: null` | `ListPrice` |
| Size | `structuredSize` passes `contenidoTotal` and `rangocapacidad` on untouched. They are rounded to 2 decimals and wrong on some multipacks, so `resolveProductSize` in `lib/measures` reads the name first and uses them only as a fallback | `structuredSize` is `null`: the size comes from the name (`lib/measures`) |
| Weighed items | `activePrice` is per **gram**; the adapter returns price per **kg** | `measurementUnit: "kg"`, price per kg |

## Things that bite

- Carrefour rejects `+` for a space in `ft=` with a 400. Use `encodeURIComponent` (`%20`), never `URLSearchParams`.
- Carrefour answers a search with **206**, and an empty result with `200 []`. Both are fine.
- Carrefour lists marketplace sellers (appliances); only seller `1` is Carrefour's own price.
- Carrefour's regional price needs the cookie. The `regionId` query parameter is silently ignored.
- A Carrefour region lists non-Córdoba stores too (Merlo, Jujuy, …). The check requires a Córdoba store plus zip code and coordinates, and `pnpm test:live` compares prices with the product page.
- Dino's responses are large (about 280 KB per 12 products). Keep `limit` small.
- A request that fails is a `StoreError`, never an empty list. Kinds: `blocked`, `unavailable`, `bad-response`, `region`, `limit`, `invalid-input`.
- The adapters send a generic user agent (`PriceCheck`), not the app's name.

## Checking against the real stores

- `pnpm test` uses saved responses in `tests/fixtures/stores/` and never touches the network.
- `pnpm test:live` compares 20 prices per store with what each website shows, and checks the region. Run it after changing an adapter or when a store looks different.
- `GET /api/stores/health` does the same from wherever the app runs (Vercel included). It is public, returns counts only, and reuses one result for five minutes.

## Dino prices from your own computer

Dino answers 403 to Vercel, so `pnpm sync:prices` (code in `lib/sync/`, see the root README) runs the Dino adapter on a home computer and posts the answers to `/api/sync/results`. They go into the catalog and `price_snapshots`, and into `synced_lookups` by typed name or barcode (migration `20261210140000_synced_lookups.sql`).

`getStoreService()` still asks Dino first. When that fails it answers from `synced_lookups` (`saved.ts`): the result has `saved: true` and `fetchedAt` is when Dino was really asked. If Dino refused (`blocked`) and nothing is saved, the outcome is a `not-synced` error. A barcode lookup also finds the barcode inside saved name searches, and lists the ones it knows nothing about in `unsyncedBarcodes`. Carrefour is always live.

## Weekly price snapshots

`GET /api/cron/price-snapshots` (Vercel Cron, daily at 06:00 UTC, see `vercel.json`) looks up every `store_products` row that has a barcode and has not been checked in 7 days, and saves its price in `price_snapshots` (one per product, region and UTC day). Code in `lib/snapshots/`. It needs `CRON_SECRET` in Vercel, migration `20261206132000_price_snapshots.sql`, and rows in `store_products` (written by pricing, DEV-08). The job stops at 240 s and the next run finishes the rest. The response and the Vercel log list, per store, how many prices were saved, how many products the store no longer sells, and how many are left.
