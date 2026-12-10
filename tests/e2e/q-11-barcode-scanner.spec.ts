import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-11 — the barcode scanner (DEV-19), on a phone. `scan.spec.ts` covers the
 * main flows on a wide screen and `scan-camera.spec.ts` a real camera read; this
 * covers what they leave out. Barcodes are typed.
 *
 * The stand-in does not reproduce row-level security: `supabase/tests/cart.sql`
 * checks that against the real database.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SERVICE = { authorization: "Bearer fake-service-key" };

type Item = { name: string; quantity?: number; unit_price?: number };

/** A new user with one list, signed in on `page`. */
async function signIn(page: Page, request: APIRequestContext, baseURL: string, items: Item[]) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { id: userId, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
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
  const list = await insert("lists", { name: "Compra del mes" });
  for (const item of items) await insert("list_items", { list_id: list.id, ...item });
  const rows = async (table: string) => {
    const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, { headers });
    return (await response.json()) as Record<string, unknown>[];
  };
  return { userId, listId: list.id, rows };
}

/** Barcodes no other test uses: the stand-in is shared. */
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

async function stockCarrefour(
  request: APIRequestContext,
  name: string,
  barcode: string,
  price: number,
) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [{ store: "carrefour", storeProductId: `carrefour-${barcode}`, name, barcode, price }],
  });
  expect(response.ok()).toBe(true);
}

async function startScanning(page: Page, store = "Carrefour") {
  await page.getByRole("radio", { name: store }).check();
  await page.getByRole("button", { name: "Empezar a escanear" }).click();
}

async function openScanner(page: Page, listId: string, store = "Carrefour") {
  await page.goto(`/lists/${listId}/scan`);
  await startScanning(page, store);
}

async function typeCode(page: Page, barcode: string) {
  await page.getByRole("button", { name: "Escribir el código" }).click();
  await page.getByLabel("Código de barras").fill(barcode);
  await page.getByRole("button", { name: "Buscar producto" }).click();
}

/** On a phone the cart is a strip on top. */
const cart = (page: Page) => page.getByRole("region", { name: "Carrito" });
const price = (page: Page) => page.getByLabel("Precio en góndola");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const product = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const put = (page: Page) => button(page, "Poner en el carrito").click();

test("from the list to the purchase: found products are saved at their shelf prices", async ({
  page,
  request,
  baseURL,
}) => {
  const milk = newBarcode();
  const treat = newBarcode();
  await stockCarrefour(request, "Leche entera 1 L", milk, 2480);
  await stockCarrefour(request, "Alfajores Havanna x 6", treat, 9800);
  const { listId, rows } = await signIn(page, request, baseURL!, [
    { name: "Leche 1 L", quantity: 2, unit_price: 2000 },
    { name: "Yerba 1 kg", unit_price: 6990 },
  ]);

  await page.goto(`/lists/${listId}`);
  await page.getByRole("link", { name: "Escanear" }).filter({ visible: true }).click();
  await startScanning(page);
  await expect(page.getByText("Tu carrito está vacío. Escaneá el primer producto.")).toBeVisible();
  await expect(cart(page)).toContainText("En el carrito: 0 de 2");

  await typeCode(page, milk);
  await expect(page.getByText("Está en tu lista", { exact: true })).toBeVisible();
  // The list asks for two.
  await expect(page.getByRole("group", { name: "Cantidad" })).toContainText("2");
  await price(page).fill("2.650,50");
  await button(page, "Sumar: Cantidad").click();
  await put(page);
  await expect(cart(page)).toContainText("En el carrito: 1 de 2");
  await expect(cart(page)).toContainText("$ 7.951,50");

  await typeCode(page, treat);
  await expect(page.getByText("No está en tu lista", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Agregarlo también a mi lista" }).uncheck();
  await put(page);
  await expect(page.getByText("Alfajores Havanna x 6 en el carrito.")).toBeVisible();
  await expect(cart(page)).toContainText("En el carrito: 1 de 2");
  await expect(cart(page)).toContainText("$ 17.751,50");

  await page.getByRole("link", { name: "Volver a la lista" }).click();
  await button(page, "Marcar como comprada").filter({ visible: true }).click();
  const sheet = page.getByRole("dialog");
  // The cart, plus the yerba that was never scanned.
  await expect(sheet).toContainText("3 productos");
  await expect(sheet).toContainText("$ 24.741,50");
  await expect(sheet.getByRole("radio", { name: "Carrefour" })).toBeChecked();
  await sheet.getByRole("button", { name: "Sí, marcar como comprada" }).click();
  await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();

  expect((await rows("purchase_lines")).map((l) => [l.name, l.quantity, l.unit_price])).toEqual([
    ["Leche 1 L", 3, 2650.5],
    ["Yerba 1 kg", 1, 6990],
    ["Alfajores Havanna x 6", 1, 9800],
  ]);
  // The list keeps its own estimate, and the cart starts over.
  expect((await rows("list_items")).map((i) => [i.name, i.quantity, i.unit_price])).toEqual([
    ["Leche 1 L", 2, 2000],
    ["Yerba 1 kg", 1, 6990],
  ]);
  expect(await rows("cart_lines")).toHaveLength(0);
});

test("a price correction can be undone, and never adds the product twice", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Alfajores Havanna x 6", code, 9800);
  const { listId, rows } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId);

  await typeCode(page, code);
  await put(page);
  await expect(cart(page)).toContainText("$ 9.800,00");

  // Added to the list by the first scan, so it is on it now.
  await typeCode(page, code);
  await expect(page.getByText("Está en tu lista", { exact: true })).toBeVisible();
  await price(page).fill("10500");
  await put(page);
  await expect(cart(page)).toContainText("$ 10.500,00");

  await button(page, "Deshacer").click();
  await expect(cart(page)).toContainText("$ 9.800,00");
  await page.reload();
  await expect(cart(page)).toContainText("$ 9.800,00");
  await expect(cart(page)).toContainText("En el carrito: 1 de 2");
  expect(await rows("cart_lines")).toHaveLength(1);
  expect(await rows("list_items")).toHaveLength(2);
});

test("an unknown barcode needs a name and a price, and the name finds it on the list", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  const { listId, rows } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId);

  await typeCode(page, code);
  await expect(page.getByText(`No encontramos el código ${code}.`)).toBeVisible();
  await put(page);
  await expect(page.getByText("Escribí qué es.")).toBeVisible();
  await expect(page.getByText("Escribí el precio que ves en la góndola.")).toBeVisible();

  await page.getByLabel("Nombre del producto").fill("Yerba 1 kg");
  await price(page).fill("abc");
  await put(page);
  await expect(page.getByText("Escribí el precio que ves en la góndola.")).toBeVisible();
  expect(await rows("cart_lines")).toHaveLength(0);

  await price(page).fill("6990");
  await put(page);
  await expect(page.getByText("Yerba 1 kg en el carrito y marcado en tu lista.")).toBeVisible();
  await expect(cart(page)).toContainText("En el carrito: 1 de 1");
  expect(await rows("list_items")).toHaveLength(1);
});

test("a typed code must have 8 to 14 digits, and may be spaced out", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Arroz largo fino 1 kg", code, 2150);
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Arroz 1 kg" }]);
  await openScanner(page, listId);

  await typeCode(page, "1234567");
  await expect(page.getByText("Un código de barras tiene entre 8 y 14 números.")).toBeVisible();

  // As printed under the bars.
  await page
    .getByLabel("Código de barras")
    .fill(`${code[0]} ${code.slice(1, 7)} ${code.slice(7)}`);
  await button(page, "Buscar producto").click();
  await expect(product(page, "Arroz largo fino 1 kg")).toBeVisible();
});

test("a lookup that cannot be made is not reported as an unknown product", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Tomate" }]);
  await openScanner(page, listId);

  await button(page, "Escribir el código").click();
  await page.getByLabel("Código de barras").fill(code);
  await page.context().setOffline(true);
  await button(page, "Buscar producto").click();
  await expect(page.getByText(`No pudimos buscar el código ${code}.`)).toBeVisible();
  await expect(page.getByText(`No encontramos el código ${code}.`)).toHaveCount(0);

  // It can still go in the cart by hand.
  await page.context().setOffline(false);
  await page.getByLabel("Nombre del producto").fill("Tomate");
  await price(page).fill("900");
  await put(page);
  await expect(cart(page)).toContainText("$ 900,00");
});

test("a slow lookup can be cancelled, and its late answer is ignored", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Arroz largo fino 1 kg", code, 2150);
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Arroz 1 kg" }]);
  await openScanner(page, listId);

  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  // The lookup is a server action: hold the ones that carry this barcode.
  await page.route("**/lists/*/scan", async (route) => {
    if (route.request().postData()?.includes(code)) await held;
    await route.continue();
  });

  await typeCode(page, code);
  await expect(button(page, "Buscando…")).toBeDisabled();
  await button(page, "Cancelar").click();
  await expect(button(page, "Escribir el código")).toBeVisible();

  const answered = page.waitForResponse((r) => !!r.request().postData()?.includes(code));
  release();
  await (await answered).finished();
  await button(page, "Escribir el código").click();
  await expect(page.getByLabel("Código de barras")).toBeVisible();
  await expect(product(page, "Arroz largo fino 1 kg")).toHaveCount(0);
});

test("changing store shows that store's price, and the choice is remembered", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Yerba Amanda 1 kg", code, 6150);
  const saved = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
    headers: SERVICE,
    data: {
      store: "dino",
      kind: "barcode",
      term: code,
      fetched_at: new Date().toISOString(),
      products: [{ barcode: code, name: "YERBA AMANDA X 1 KG", price: 6990 }],
    },
  });
  expect(saved.ok()).toBe(true);
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId, "Carrefour");
  await typeCode(page, code);
  await expect(price(page)).toHaveValue("6.150,00");

  await button(page, "Carrefour: cambiar de súper").click();
  await startScanning(page, "Dino");
  await expect(price(page)).toHaveValue("6.990,00");
  await expect(page.getByText("Precio online en Dino: $ 6.990,00, de hoy.")).toBeVisible();

  await page.reload();
  await expect(button(page, "Dino: cambiar de súper")).toBeVisible();
  await expect(page.getByText("¿En qué súper estás?")).toHaveCount(0);
});

test("after denying the camera, typing works and the camera can be tried again", async ({
  page,
  request,
  baseURL,
}) => {
  // Refused until the test "allows" it; then a blank canvas plays the camera.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      if (!(window as { cameraAllowed?: boolean }).cameraAllowed) {
        throw new DOMException("no", "NotAllowedError");
      }
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")!.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.captureStream(5);
    };
  });
  const code = newBarcode();
  await stockCarrefour(request, "Arroz largo fino 1 kg", code, 2150);
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Arroz 1 kg" }]);
  await openScanner(page, listId);
  const denied = page.getByRole("heading", { name: "No podemos usar la cámara" });
  await expect(denied).toBeVisible();

  await typeCode(page, code);
  await put(page);
  await expect(cart(page)).toContainText("En el carrito: 1 de 1");
  await expect(cart(page)).toContainText("$ 2.150,00");
  await expect(denied).toBeVisible();

  await page.evaluate(() => {
    (window as { cameraAllowed?: boolean }).cameraAllowed = true;
  });
  await button(page, "Probar de nuevo").click();
  await expect(page.getByText("Apuntá al código de barras")).toBeVisible();
  await expect(denied).toHaveCount(0);
});

test("one user cannot see another's cart or shelf prices", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Leche entera 1 L", code, 2480);
  const ana = await signIn(page, request, baseURL!, [{ name: "Leche 1 L" }]);
  await openScanner(page, ana.listId);
  await typeCode(page, code);
  await price(page).fill("2650");
  await put(page);
  await expect(cart(page)).toContainText("$ 2.650,00");

  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const other = await context.newPage();
  const beto = await signIn(other, request, baseURL!, [{ name: "Leche 1 L" }]);

  await other.goto(`/lists/${ana.listId}/scan`);
  await expect(other.getByRole("heading", { name: "No encontramos esta lista" })).toBeVisible();
  await expect(other.getByText("2.650,00")).toHaveCount(0);

  // The same product on their own list: the store's price, not what Ana typed.
  await openScanner(other, beto.listId);
  await expect(cart(other)).toContainText("En el carrito: 0 de 1");
  await typeCode(other, code);
  await expect(price(other)).toHaveValue("2.480,00");
  expect(await beto.rows("cart_lines")).toHaveLength(0);
  await context.close();
});

test("a list that fails to load says so, and can be retried", async ({
  page,
  request,
  baseURL,
}) => {
  const { userId, listId } = await signIn(page, request, baseURL!, [{ name: "Tomate" }]);
  const failReads = async (listsRead: boolean) => {
    const response = await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${userId}`, {
      data: { fail: { listsRead } },
    });
    expect(response.ok()).toBe(true);
  };

  await failReads(true);
  await page.goto(`/lists/${listId}/scan`);
  await expect(page.getByText("No pudimos abrir tu lista")).toBeVisible();
  await expect(page.getByText("No encontramos esta lista")).toHaveCount(0);

  await failReads(false);
  await button(page, "Intentar de nuevo").click();
  await expect(page.getByText("¿En qué súper estás?")).toBeVisible();
});

test("the scanner asks a signed-out visitor to sign in", async ({ page }) => {
  const path = "/lists/00000000-0000-4000-8000-000000000000/scan";
  await page.goto(path);
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`);
});
