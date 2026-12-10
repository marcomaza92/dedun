/**
 * Preloaded into the app's server during local e2e runs (see
 * `playwright.config.ts`): requests to the two stores go to the stand-in
 * instead, so no test ever calls a real store.
 */
const STORES = new Set(["www.dinoonline.com.ar", "www.carrefour.com.ar"]);
const standIn = process.env.FAKE_STORES_URL;
const realFetch = globalThis.fetch;

if (standIn) {
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!STORES.has(url.hostname)) return realFetch(input, init);
    return realFetch(`${standIn}/__stores/${url.hostname}${url.pathname}${url.search}`, init);
  };
}
