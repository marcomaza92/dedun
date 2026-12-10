import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-19 — scanning barcodes while shopping. Barcodes are typed: reading them
 * with a camera is covered by `scan-camera.spec.ts`.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

const SERVICE = { authorization: "Bearer fake-service-key" };

type Item = { name: string; quantity?: number; unit_price?: number };

async function signIn(page: Page, request: APIRequestContext, baseURL: string, items: Item[]) {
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
  const headers = { authorization: `Bearer ${access_token}` };

  const insert = async (table: string, data: object) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, { headers, data });
    return ((await response.json()) as { id: string }[])[0];
  };
  const list = await insert("lists", { name: "Compra del mes" });
  for (const item of items) await insert("list_items", { list_id: list.id, ...item });
  const rows = async (table: string) => {
    const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, { headers });
    return (await response.json()) as Record<string, unknown>[];
  };
  return { listId: list.id, rows };
}

/** Barcodes no other test uses: the stand-in is shared. */
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

const stockCarrefour = (request: APIRequestContext, name: string, barcode: string, price: number) =>
  request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [{ store: "carrefour", storeProductId: `carrefour-${barcode}`, name, barcode, price }],
  });

async function openScanner(page: Page, listId: string, store = "Carrefour") {
  await page.goto(`/lists/${listId}`);
  await page.getByRole("link", { name: "Escanear" }).filter({ visible: true }).click();
  await expect(page.getByText("¿En qué súper estás?")).toBeVisible();
  await page.getByRole("radio", { name: store }).check();
  await page.getByRole("button", { name: "Empezar a escanear" }).click();
}

async function typeCode(page: Page, barcode: string) {
  await page.getByRole("button", { name: "Escribir el código" }).click();
  await page.getByLabel("Código de barras").fill(barcode);
  await page.getByRole("button", { name: "Buscar producto" }).click();
}

const cart = (page: Page) => page.getByRole("complementary", { name: "Carrito" });
const put = (page: Page) => page.getByRole("button", { name: "Poner en el carrito" }).click();

test.use({ viewport: { width: 1440, height: 900 } });

test("a product on the list goes in the cart, and its corrected price survives a reload", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Leche entera La Serenísima 1 L", code, 2480);
  const { listId, rows } = await signIn(page, request, baseURL!, [
    { name: "Leche 1 L", quantity: 2 },
    { name: "Yerba 1 kg" },
  ]);
  await openScanner(page, listId);
  await expect(cart(page)).toContainText("0 de 2 productos");

  await typeCode(page, code);
  await expect(page.getByText("Está en tu lista")).toBeVisible();
  await expect(page.getByText("Precio online en Carrefour: $ 2.480,00, de hoy.")).toBeVisible();
  await expect(page.getByLabel("Precio en góndola")).toHaveValue("2.480,00");
  await page.getByLabel("Precio en góndola").fill("2650");
  await expect(page.getByText("$ 2.650,00 por litro")).toBeVisible();
  await put(page);

  await expect(page.getByText("Leche 1 L en el carrito y marcado en tu lista.")).toBeVisible();
  await expect(cart(page)).toContainText("1 de 2 productos");
  await expect(cart(page)).toContainText("$ 5.300,00");

  await page.reload();
  await expect(cart(page)).toContainText("$ 5.300,00");
  // Scanning it again shows the shelf price, which can be corrected again.
  await typeCode(page, code);
  await expect(page.getByLabel("Precio en góndola")).toHaveValue("2.650,00");
  await page.getByLabel("Precio en góndola").fill("2700");
  await put(page);
  await expect(cart(page)).toContainText("$ 5.400,00");
  await page.reload();
  await expect(cart(page)).toContainText("$ 5.400,00");

  // The typed price is the user's: the shared catalog keeps the store's.
  const [link] = await (
    await request.get(
      `${FAKE_SUPABASE_URL}/rest/v1/store_products?store_product_id=eq.carrefour-${code}`,
      { headers: SERVICE },
    )
  ).json();
  expect(link.price_snapshots.map((s: { price: number }) => s.price)).toEqual([2480]);
  expect(await rows("cart_lines")).toHaveLength(1);

  // No Dino price is known, so the next sync is asked for one.
  const queued = await (
    await request.get(`${FAKE_SUPABASE_URL}/rest/v1/scanned_barcodes?barcode=eq.${code}`, {
      headers: SERVICE,
    })
  ).json();
  expect(queued).toHaveLength(1);
});

test("marking the list as purchased uses what is in the cart", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Leche entera 1 L", code, 2480);
  const { listId, rows } = await signIn(page, request, baseURL!, [
    { name: "Leche 1 L", quantity: 2, unit_price: 2000 },
    { name: "Yerba 1 kg", unit_price: 6990 },
  ]);
  await openScanner(page, listId);
  await typeCode(page, code);
  await page.getByLabel("Precio en góndola").fill("2650");
  await put(page);
  await expect(cart(page)).toContainText("$ 5.300,00");

  await page.getByRole("link", { name: "Volver a la lista" }).click();
  await page.getByRole("button", { name: "Marcar como comprada" }).filter({ visible: true }).click();
  const sheet = page.getByRole("dialog");
  // 2 × 2650 from the cart, plus the yerba that was never scanned.
  await expect(sheet).toContainText("$ 12.290,00");
  await expect(sheet.getByRole("radio", { name: "Carrefour" })).toBeChecked();
  await sheet.getByRole("button", { name: "Sí, marcar como comprada" }).click();
  await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();

  const lines = await rows("purchase_lines");
  expect(lines.map((l) => [l.name, l.quantity, l.unit_price])).toEqual([
    ["Leche 1 L", 2, 2650],
    ["Yerba 1 kg", 1, 6990],
  ]);
  expect(await rows("cart_lines")).toHaveLength(0);
});

test("a product that is not on the list is offered to it, and can be undone", async ({
  page,
  request,
  baseURL,
}) => {
  const code = newBarcode();
  await stockCarrefour(request, "Alfajores Havanna x 6", code, 9800);
  const { listId, rows } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId);

  await typeCode(page, code);
  await expect(page.getByText("No está en tu lista")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Agregarlo también a mi lista" })).toBeChecked();
  await put(page);
  await expect(cart(page)).toContainText("1 de 2 productos");
  expect((await rows("list_items")).map((i) => i.name)).toContain("Alfajores Havanna x 6");

  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(cart(page)).toContainText("0 de 1 productos");
  expect(await rows("list_items")).toHaveLength(1);

  // Without the checkbox it is in the cart but not on the list.
  await typeCode(page, code);
  await page.getByRole("checkbox", { name: "Agregarlo también a mi lista" }).uncheck();
  await put(page);
  await expect(cart(page)).toContainText("$ 9.800,00");
  await expect(cart(page)).toContainText("0 de 1 productos");
  expect(await rows("list_items")).toHaveLength(1);
});

test("an unknown barcode is typed by hand", async ({ page, request, baseURL }) => {
  const code = newBarcode();
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId, "Dino");

  await typeCode(page, code);
  await expect(page.getByText(`No encontramos el código ${code}.`)).toBeVisible();
  await put(page);
  await expect(page.getByText("Escribí qué es.")).toBeVisible();
  await page.getByLabel("Nombre del producto").fill("Galletitas de avena");
  await page.getByLabel("Precio en góndola").fill("1890");
  await put(page);
  await expect(cart(page)).toContainText("Galletitas de avena");
  await expect(cart(page)).toContainText("$ 1.890,00");
});

test("a saved Dino price is used in Dino", async ({ page, request, baseURL }) => {
  const code = newBarcode();
  await request.post(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
    headers: SERVICE,
    data: {
      store: "dino",
      kind: "barcode",
      term: code,
      fetched_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      products: [{ barcode: code, name: "YERBA AMANDA X 1 KG", price: 6990 }],
    },
  });
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Yerba 1 kg" }]);
  await openScanner(page, listId, "Dino");

  await typeCode(page, code);
  await expect(page.getByText("Precio online en Dino: $ 6.990,00, de hace 3 días.")).toBeVisible();
  await expect(page.getByText("Está en tu lista")).toBeVisible();
});

test("a scale label asks what it is and what it costs", async ({ page, request, baseURL }) => {
  const { listId } = await signIn(page, request, baseURL!, [
    { name: "Queso cremoso" },
    { name: "Tomate" },
  ]);
  await openScanner(page, listId);

  await typeCode(page, "2000123043700");
  await expect(page.getByText("Es un producto por peso.")).toBeVisible();
  await page.getByRole("button", { name: "Queso cremoso" }).click();
  await page.getByLabel("Precio de la etiqueta").fill("4370");
  await put(page);
  await expect(page.getByText("Queso cremoso en el carrito y marcado en tu lista.")).toBeVisible();
  await expect(cart(page)).toContainText("$ 4.370,00");
});

test("a failed save keeps what was typed and can be retried", async ({
  page,
  request,
  baseURL,
}) => {
  const { listId } = await signIn(page, request, baseURL!, [{ name: "Tomate" }]);
  await openScanner(page, listId);
  await typeCode(page, "2000123043700");
  await page.getByLabel("¿Qué es?").fill("Tomate");
  await page.getByLabel("Precio de la etiqueta").fill("900");

  await page.context().setOffline(true);
  await put(page);
  await expect(page.getByText("No pudimos guardarlo.")).toBeVisible();
  await expect(page.getByLabel("Precio de la etiqueta")).toHaveValue("900,00");

  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(cart(page)).toContainText("$ 900,00");
});

for (const [error, title, retry] of [
  ["NotAllowedError", "No podemos usar la cámara", true],
  ["NotFoundError", "No encontramos una cámara", false],
] as const) {
  test(`when the camera fails with ${error}, the barcode can be typed`, async ({
    page,
    request,
    baseURL,
  }) => {
    await page.addInitScript((name) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", name));
    }, error);
    const code = newBarcode();
    await stockCarrefour(request, "Arroz largo fino 1 kg", code, 2150);
    const { listId } = await signIn(page, request, baseURL!, [{ name: "Arroz 1 kg" }]);
    await openScanner(page, listId);

    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("button", { name: "Probar de nuevo" })).toHaveCount(retry ? 1 : 0);
    await typeCode(page, code);
    await expect(page.getByRole("heading", { name: "Arroz largo fino 1 kg" })).toBeVisible();
  });
}
