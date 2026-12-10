import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-18 — Dino refuses every request, so lists are priced from what
 * `pnpm sync:prices` saved. Carrefour stays live.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);

  const insert = async (table: string, data: object) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, {
      headers: { authorization: `Bearer ${access_token}` },
      data,
    });
    return ((await response.json()) as { id: string }[])[0];
  };
  return async (names: string[]) => {
    const list = await insert("lists", { name: "Compras" });
    for (const name of names) await insert("list_items", { list_id: list.id, name });
    return list.id;
  };
}

/** Words and barcodes no other test uses: the stand-in is shared. */
// Letters only: a word such as "z4kg" would be read as a package size.
const newWord = () =>
  `z${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

const stockCarrefour = (request: APIRequestContext, name: string, barcode: string, price: number) =>
  request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [{ store: "carrefour", storeProductId: `carrefour-${barcode}`, name, barcode, price }],
  });

/** Dino answers 403 to anything mentioning these. */
async function refuseDino(request: APIRequestContext, ...words: string[]) {
  for (const word of words) {
    await request.post(`${FAKE_SUPABASE_URL}/__fake/outages`, {
      data: { store: "dino", word, down: true, status: 403 },
    });
  }
}

async function sync(
  request: APIRequestContext,
  term: string,
  name: string,
  barcode: string,
  price: number,
  daysAgo: number,
) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
    headers: { authorization: "Bearer fake-service-key" },
    data: {
      store: "dino",
      kind: "name",
      term,
      fetched_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
      products: [
        {
          store: "dino",
          storeProductId: `dino-${barcode}`,
          barcode,
          name,
          brand: null,
          category: null,
          categories: [],
          price,
          listPrice: null,
          soldByWeight: false,
          structuredSize: null,
          inStock: true,
          url: "https://www.dinoonline.com.ar/x",
          imageUrl: null,
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const options = (page: Page) =>
  page.getByRole("region", { name: "Más baratos", exact: true }).getByRole("button");
const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function pick(page: Page, text: string) {
  await options(page).filter({ hasText: text }).click();
  await page
    .getByRole("complementary", { name: "Resumen" })
    .getByRole("button", { name: "Usar este producto" })
    .click();
}

test("a synced product gets a Dino price, its age, candidates and a store total", async ({
  page,
  request,
  baseURL,
}) => {
  const word = newWord();
  const barcode = newBarcode();
  const name = `Yerba ${word} 1 kg`;
  await refuseDino(request, word, barcode);
  await stockCarrefour(request, name, barcode, 6150);
  await sync(request, `yerba ${word}`, name, barcode, 5990, 2);
  const makeList = await signIn(page, request, baseURL!);
  const id = await makeList([`Yerba ${word}`]);

  await page.goto(`/lists/${id}`);
  await hydrated(page);
  await page.getByRole("button", { name: "Poner precio a la lista" }).click();
  await expect(page.getByText("1 de 1 productos con precio")).toBeVisible();
  await expect(page.getByText("Precio de Dino de hace 2 días")).toBeVisible();

  await page.getByRole("link", { name: "Elegir productos" }).click();
  // The same barcode is listed once, at the lower price: Dino's.
  await expect(options(page)).toContainText("$ 5.990,00");
  await expect(options(page)).toContainText("Precio de Dino de hace 2 días");
  await expect(page.getByText("no respondió")).toHaveCount(0);
  await pick(page, "$ 5.990,00");

  await expect(card(page, "Todo en Dino")).toContainText("$ 5.990,00");
  await expect(card(page, "Todo en Dino")).toContainText("Precio de Dino de hace 2 días");
  await expect(card(page, "Todo en Carrefour")).toContainText("$ 6.150,00");
  await expect(card(page, "Todo en Carrefour")).not.toContainText("Precio de Dino");

  // And it is still there after loading the comparison again.
  await page.reload();
  await expect(card(page, "Todo en Dino")).toContainText("$ 5.990,00");
  await expect(card(page, "Todo en Dino")).toContainText("Precio de Dino de hace 2 días");
});

test("a Dino price older than a week is marked as old", async ({ page, request, baseURL }) => {
  const word = newWord();
  const barcode = newBarcode();
  await refuseDino(request, word, barcode);
  await sync(request, `yerba ${word}`, `Yerba ${word} 1 kg`, barcode, 5990, 10);
  const makeList = await signIn(page, request, baseURL!);
  const id = await makeList([`Yerba ${word}`]);

  await page.goto(`/lists/${id}/choose`);

  await expect(options(page)).toContainText("Precio de Dino de hace 10 días (viejo)");
});

test("a product not synced yet says so, and is not reported as a failure", async ({
  page,
  request,
  baseURL,
}) => {
  const word = newWord();
  const barcode = newBarcode();
  await refuseDino(request, word, barcode);
  await stockCarrefour(request, `Yerba ${word} 1 kg`, barcode, 6150);
  const makeList = await signIn(page, request, baseURL!);
  const id = await makeList([`Yerba ${word}`]);

  await page.goto(`/lists/${id}`);
  await hydrated(page);
  await page.getByRole("button", { name: "Poner precio a la lista" }).click();
  await expect(page.getByText("Todavía no tenemos el precio de Dino de 1 producto.")).toBeVisible();
  await expect(page.getByText("no respondió")).toHaveCount(0);

  await page.getByRole("link", { name: "Elegir productos" }).click();
  await expect(
    page.getByText("Todavía no tenemos el precio de Dino: estas opciones son de Carrefour."),
  ).toBeVisible();
  await expect(page.getByText("no respondió")).toHaveCount(0);
  await pick(page, "$ 6.150,00");

  await expect(card(page, "Todo en Dino")).toContainText(
    `Todavía no tenemos el precio de Dino: yerba ${word}`,
  );
  await expect(page.getByText("No pudimos")).toHaveCount(0);
});
