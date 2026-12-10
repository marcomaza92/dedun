import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";
import { sync } from "./support/sync-command";

/**
 * Q-12 — full regression for v0.1.0. Follows one shop across the price sync
 * (DEV-17), pricing from saved prices (DEV-18) and the scanner (DEV-19): what
 * the real `pnpm sync:prices` saves is what the list and the scanner show, and
 * what the scanner cannot find is what the next sync looks up.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");
// The command takes seconds to start and asks Dino once per second.
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1440, height: 900 } });

const SERVICE = { authorization: "Bearer fake-service-key" };

/** Words and barcodes no other test uses: the stand-in is shared. */
// Letters only: a word such as "q4kg" would be read as a package size.
const newWord = () =>
  `r${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

async function signIn(page: Page, request: APIRequestContext, baseURL: string, name = "Ana Gómez") {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, { data: { name } });
  expect(created.ok()).toBe(true);
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);
  const headers = { authorization: `Bearer ${access_token}` };

  const insert = async (table: string, data: object) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, { headers, data });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { id: string }[])[0];
  };
  return {
    async makeList(items: string[]) {
      const list = await insert("lists", { name: "Compra del mes" });
      for (const item of items) await insert("list_items", { list_id: list.id, name: item });
      return list.id;
    },
    async rows(table: string) {
      const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, { headers });
      expect(response.ok()).toBe(true);
      return (await response.json()) as Record<string, unknown>[];
    },
  };
}

async function stock(
  request: APIRequestContext,
  store: "dino" | "carrefour",
  name: string,
  barcode: string,
  price: number,
) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [{ store, storeProductId: `${store}-${barcode}`, name, barcode, price }],
  });
  expect(response.ok()).toBe(true);
}

/** While `down`, Dino answers 403 to anything mentioning these, as it does to Vercel. */
async function refuseDino(request: APIRequestContext, words: string[], down = true) {
  for (const word of words) {
    const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/outages`, {
      data: { store: "dino", word, down, status: 403 },
    });
    expect(response.ok()).toBe(true);
  }
}

/** The owner's computer: Dino answers it, and goes on refusing the app afterwards. */
async function syncFromHome(request: APIRequestContext, baseURL: string, mine: string[]) {
  await refuseDino(request, mine, false);
  const run = await sync(baseURL, mine);
  await refuseDino(request, mine);
  return run;
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const cart = (page: Page) => page.getByRole("complementary", { name: "Carrito" });
const shelfPrice = (page: Page) => page.getByLabel("Precio en góndola");
const putInCart = (page: Page) =>
  page.getByRole("button", { name: "Poner en el carrito" }).click();

async function startScanningInDino(page: Page) {
  await page.getByRole("link", { name: "Escanear" }).filter({ visible: true }).click();
  await page.getByRole("radio", { name: "Dino" }).check();
  await page.getByRole("button", { name: "Empezar a escanear" }).click();
}

async function typeCode(page: Page, barcode: string) {
  await page.getByRole("button", { name: "Escribir el código" }).click();
  await page.getByLabel("Código de barras").fill(barcode);
  await page.getByRole("button", { name: "Buscar producto" }).click();
}

test("one shop: sync prices, price the list, scan in the store and record the purchase", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const word = newWord();
  const yerba = { asked: `Yerba ${word}`, name: `Yerba ${word} 1 kg`, code: newBarcode() };
  const alfajores = { name: `Alfajores ${word} x 6`, code: newBarcode() };
  const mine = [word, yerba.code, alfajores.code];
  await stock(request, "dino", yerba.name, yerba.code, 5990);
  await stock(request, "carrefour", yerba.name, yerba.code, 6150);
  // Not on the list: it is picked up in the store.
  await stock(request, "dino", alfajores.name, alfajores.code, 2350);
  await stock(request, "carrefour", alfajores.name, alfajores.code, 2480);
  await refuseDino(request, mine);

  const ana = await signIn(page, request, baseURL!);
  const listId = await ana.makeList([yerba.asked]);

  await test.step("before any sync, the list says Dino's price is missing", async () => {
    await page.goto(`/lists/${listId}`);
    await hydrated(page);
    await page.getByRole("button", { name: "Poner precio a la lista" }).click();
    await expect(
      page.getByText("Todavía no tenemos el precio de Dino de 1 producto."),
    ).toBeVisible();
  });

  await test.step("the sync looks up the typed name", async () => {
    const run = await syncFromHome(request, baseURL!, mine);
    expect(run.output).toContain("Looked up 1 of 1: 1 saved, 0 not found, 0 failed.");
    expect(run.code).toBe(0);
  });

  await test.step("the list is priced with what was synced", async () => {
    await page.getByRole("link", { name: "Elegir productos" }).click();
    const options = region(page, "Más baratos").getByRole("button").filter({ hasText: word });
    await expect(options).toContainText("$ 5.990,00");
    await expect(options).toContainText("Precio de Dino de hoy");
    await options.click();
    await page
      .getByRole("complementary", { name: "Resumen" })
      .getByRole("button", { name: "Usar este producto" })
      .click();
    await expect(region(page, "Todo en Dino")).toContainText("$ 5.990,00");
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 6.150,00");
  });

  await test.step("scanning the listed product shows the synced price", async () => {
    await page.goto(`/lists/${listId}`);
    await startScanningInDino(page);
    await typeCode(page, yerba.code);
    await expect(page.getByText("Está en tu lista")).toBeVisible();
    await expect(page.getByText("Precio online en Dino: $ 5.990,00, de hoy.")).toBeVisible();
    await expect(shelfPrice(page)).toHaveValue("5.990,00");
    // The shelf says something else.
    await shelfPrice(page).fill("6200");
    await putInCart(page);
    await expect(cart(page)).toContainText("1 de 1 productos");
    await expect(cart(page)).toContainText("$ 6.200,00");
  });

  await test.step("a product never synced has no Dino price yet", async () => {
    await typeCode(page, alfajores.code);
    await expect(page.getByText("No está en tu lista")).toBeVisible();
    await expect(
      page.getByText(
        "Todavía no tenemos el precio de Dino. Precio online en Carrefour: $ 2.480,00, de hoy.",
      ),
    ).toBeVisible();
    // Another store's price is not offered as this shelf's.
    await expect(shelfPrice(page)).toHaveValue("");
    await shelfPrice(page).fill("2300");
    await putInCart(page);
    await expect(cart(page)).toContainText("2 de 2 productos");
    await expect(cart(page)).toContainText("$ 8.500,00");
  });

  await test.step("the next sync looks up what was chosen, scanned and added", async () => {
    const run = await syncFromHome(request, baseURL!, mine);
    // The chosen yerba's barcode, the scanned barcode and the new item's name.
    expect(run.output).toContain("Looked up 3 of 3: 3 saved, 0 not found, 0 failed.");
    expect(run.code).toBe(0);
  });

  await test.step("scanning it again shows Dino's price and keeps the shelf price", async () => {
    await page.reload();
    await expect(cart(page)).toContainText("$ 8.500,00");
    await typeCode(page, alfajores.code);
    await expect(page.getByText("Precio online en Dino: $ 2.350,00, de hoy.")).toBeVisible();
    await expect(shelfPrice(page)).toHaveValue("2.300,00");
  });

  await test.step("the purchase records the shelf prices and empties the cart", async () => {
    await page.goto(`/lists/${listId}`);
    await hydrated(page);
    await page
      .getByRole("button", { name: "Marcar como comprada" })
      .filter({ visible: true })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toContainText("$ 8.500,00");
    await expect(sheet.getByRole("radio", { name: "Dino" })).toBeChecked();
    await sheet.getByRole("button", { name: "Sí, marcar como comprada" }).click();
    await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();

    expect((await ana.rows("purchase_lines")).map((l) => [l.name, l.unit_price])).toEqual([
      [yerba.asked, 6200],
      [alfajores.name, 2300],
    ]);
    expect(await ana.rows("cart_lines")).toHaveLength(0);
  });

  await test.step("another account shares the synced price, not the list or shelf price", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const other = await context.newPage();
    const bruno = await signIn(other, request, baseURL!, "Bruno Díaz");
    const ownList = await bruno.makeList([yerba.asked]);

    await other.goto(`/lists/${listId}/scan`);
    await expect(other.getByRole("heading", { name: "No encontramos esta lista" })).toBeVisible();

    await other.goto(`/lists/${ownList}`);
    await startScanningInDino(other);
    await expect(cart(other)).toContainText("0 de 1 productos");
    await typeCode(other, yerba.code);
    await expect(other.getByText("Precio online en Dino: $ 5.990,00, de hoy.")).toBeVisible();
    await expect(shelfPrice(other)).toHaveValue("5.990,00");
    await context.close();
  });
});

test("when Dino refuses the sync too, nothing is saved and the shop still works", async ({
  page,
  request,
  baseURL,
}) => {
  const word = newWord();
  const barcode = newBarcode();
  const name = `Yerba ${word} 1 kg`;
  await stock(request, "carrefour", name, barcode, 6150);
  await refuseDino(request, [word, barcode]);
  const ana = await signIn(page, request, baseURL!);
  const listId = await ana.makeList([`Yerba ${word}`]);

  const first = await sync(baseURL!, [word, barcode]);
  expect(first.output).toContain("Looked up 1 of 1: 0 saved, 0 not found, 1 failed.");

  await page.goto(`/lists/${listId}`);
  await hydrated(page);
  await page.getByRole("button", { name: "Poner precio a la lista" }).click();
  await expect(page.getByText("Todavía no tenemos el precio de Dino de 1 producto.")).toBeVisible();
  await expect(page.getByText("no respondió")).toHaveCount(0);

  await startScanningInDino(page);
  await typeCode(page, barcode);
  await expect(
    page.getByText(
      "Todavía no tenemos el precio de Dino. Precio online en Carrefour: $ 6.150,00, de hoy.",
    ),
  ).toBeVisible();
  await putInCart(page);
  await expect(page.getByText("Escribí el precio que ves en la góndola.")).toBeVisible();
  await shelfPrice(page).fill("6300");
  await putInCart(page);
  await expect(cart(page)).toContainText("$ 6.300,00");

  // Nothing was marked as answered: the name and the scanned barcode are asked again.
  const second = await sync(baseURL!, [word, barcode]);
  expect(second.output).toContain("Looked up 2 of 2: 0 saved, 0 not found, 2 failed.");
  const saved = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
    headers: SERVICE,
    params: { term: `in.("yerba ${word}","${barcode}")` },
  });
  expect(await saved.json()).toEqual([]);
});
