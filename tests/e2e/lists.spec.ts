import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-03 — private lists and list history, against the local Supabase stand-in.
 * Row-level security is not covered here: see `supabase/tests/rls_lists.sql`.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function newUser(request: APIRequestContext) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  return {
    cookieValue,
    fail: (fail: { listsRead?: boolean; listsWrite?: boolean }) =>
      request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${id}`, { data: { fail } }),
  };
}

async function signIn(page: Page, cookieValue: string, baseURL: string) {
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);
}

/** A second browser with the same account: another device. */
async function otherDevice(browser: Browser, cookieValue: string, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, cookieValue, baseURL);
  return page;
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page, selector: string) {
  await page.waitForFunction((css) => {
    const element = document.querySelector(css);
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  }, selector);
}

async function createList(page: Page) {
  await page.goto("/lists");
  await hydrated(page, "main button");
  await page.getByRole("button", { name: "Crear una lista" }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Tu lista está vacía" })).toBeVisible();
  await hydrated(page, "main button");
}

const sheet = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const openProduct = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const save = (page: Page) => sheet(page).getByRole("button", { name: "Guardar producto" }).click();
const add = (page: Page, label: string) =>
  sheet(page).getByRole("button", { name: `Sumar: ${label}`, exact: true }).click();

async function addFirstProduct(page: Page, name: string, price: string) {
  await page.getByRole("button", { name: "Agregar un producto" }).click();
  await sheet(page).getByLabel("Producto").fill(name);
  await sheet(page).getByLabel("Precio unitario").fill(price);
  await save(page);
  await expect(row(page, name)).toBeVisible();
}

test("creates a list, adds products and totals them", async ({ page, request, baseURL }) => {
  const user = await newUser(request);
  await signIn(page, user.cookieValue, baseURL!);
  await page.goto("/lists");
  await expect(page.getByRole("heading", { name: "Todavía no hay listas" })).toBeVisible();

  await createList(page);
  await addFirstProduct(page, "Leche 1 L", "2.480");
  await expect(row(page, "Leche 1 L")).toContainText("$ 2.480,00 por litro");

  const quickAdd = page.getByRole("textbox", { name: "Agregar un producto" });
  await quickAdd.fill("Huevos");
  await quickAdd.press("Enter");
  await expect(row(page, "Huevos")).toContainText("Sin precio");
  await expect(quickAdd).toHaveValue("");

  await page.getByRole("link", { name: "Volver a tus listas" }).click();
  const card = page.getByRole("link", { name: /Lista nueva/ });
  await expect(card).toContainText("2 productos · Editada hoy");
  await expect(card).toContainText("$ 2.480,00");
});

test("a list survives a change of device, split included", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const user = await newUser(request);
  await signIn(page, user.cookieValue, baseURL!);
  await createList(page);
  await addFirstProduct(page, "Yerba 1 kg", "6990");

  await openProduct(page, "Yerba 1 kg");
  await sheet(page).getByRole("button", { name: "Agregar persona" }).click();
  await sheet(page).getByLabel("Nombre de la persona").fill("Luis");
  await sheet(page).getByLabel("Nombre de la persona").press("Enter");
  await add(page, "Cantidad de Luis");
  await save(page);
  await expect(sheet(page)).toHaveCount(0);

  const phone = await otherDevice(browser, user.cookieValue, baseURL!);
  await phone.goto(page.url());
  await expect(row(phone, "Yerba 1 kg")).toContainText("$ 6.990,00");
  await hydrated(phone, "main button");
  await openProduct(phone, "Yerba 1 kg");
  await expect(sheet(phone).getByRole("group", { name: "Cantidad de Luis" })).toContainText("1");
  await phone.context().close();
});

test("another account does not see the list", async ({ page, request, browser, baseURL }) => {
  const ana = await newUser(request);
  await signIn(page, ana.cookieValue, baseURL!);
  await createList(page);

  const beto = await newUser(request);
  const other = await otherDevice(browser, beto.cookieValue, baseURL!);
  await other.goto(page.url());
  await expect(other.getByRole("heading", { name: "No encontramos esta lista" })).toBeVisible();
  await other.context().close();
});

test.describe("two devices editing the same product", () => {
  async function bothOpen(page: Page, request: APIRequestContext, browser: Browser, baseURL: string) {
    const user = await newUser(request);
    await signIn(page, user.cookieValue, baseURL);
    await createList(page);
    await addFirstProduct(page, "Leche 1 L", "2480");
    const phone = await otherDevice(browser, user.cookieValue, baseURL);
    await phone.goto(page.url());
    await hydrated(phone, "main button");
    // Both read the same version before either saves.
    await openProduct(page, "Leche 1 L");
    await openProduct(phone, "Leche 1 L");
    return phone;
  }

  test("the second save is held back and shows both versions", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const phone = await bothOpen(page, request, browser, baseURL!);
    for (let i = 0; i < 3; i++) await add(page, "Cantidad");
    await save(page);
    await expect(row(page, "Leche 1 L")).toContainText("$ 9.920,00");

    await add(phone, "Cantidad");
    await save(phone);
    await expect(phone.getByRole("main").getByRole("alert")).toContainText("Esta lista cambió en otro dispositivo");
    await expect(phone.getByText("Cantidad: 2")).toBeVisible();
    await expect(phone.getByText("Cantidad: 4")).toBeVisible();

    await phone.getByRole("button", { name: "Ver la lista actualizada" }).click();
    await expect(row(phone, "Leche 1 L")).toContainText("$ 9.920,00");
    await phone.context().close();
  });

  test("saving anyway applies only what this device changed", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const phone = await bothOpen(page, request, browser, baseURL!);
    await sheet(page).getByLabel("Precio unitario").fill("3000");
    await save(page);
    await expect(row(page, "Leche 1 L")).toContainText("$ 3.000,00");

    await add(phone, "Cantidad");
    await save(phone);
    await phone.getByRole("button", { name: "Guardar mi cambio igual" }).click();
    // This device's quantity, the other device's price.
    await expect(row(phone, "Leche 1 L")).toContainText("$ 6.000,00");

    await page.reload();
    await expect(row(page, "Leche 1 L")).toContainText("$ 6.000,00");
    await phone.context().close();
  });

  test("removing a product someone else just changed asks first", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const phone = await bothOpen(page, request, browser, baseURL!);
    await add(page, "Cantidad");
    await save(page);
    await expect(sheet(page)).toHaveCount(0);

    await sheet(phone).getByRole("button", { name: "Quitar de la lista" }).click();
    await expect(phone.getByText("Quitar de la lista")).toBeVisible();
    await expect(phone.getByText("Cantidad: 2")).toBeVisible();
    await phone.getByRole("button", { name: "Guardar mi cambio igual" }).click();
    await expect(phone.getByRole("heading", { name: "Tu lista está vacía" })).toBeVisible();
    await phone.context().close();
  });

  test("editing a product someone else removed can put it back", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const phone = await bothOpen(page, request, browser, baseURL!);
    await sheet(page).getByRole("button", { name: "Quitar de la lista" }).click();
    await expect(sheet(page)).toHaveCount(0);

    await add(phone, "Cantidad");
    await save(phone);
    await expect(phone.getByText("Se quitó de la lista")).toBeVisible();
    await phone.getByRole("button", { name: "Guardar mi cambio igual" }).click();
    await expect(row(phone, "Leche 1 L")).toContainText("$ 4.960,00");
    await phone.context().close();
  });
});

test("a failed save keeps what was typed and can be retried", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await newUser(request);
  await signIn(page, user.cookieValue, baseURL!);
  await createList(page);
  await user.fail({ listsWrite: true });
  await page.getByRole("button", { name: "Agregar un producto" }).click();
  await sheet(page).getByLabel("Producto").fill("Pan");
  await save(page);
  await expect(sheet(page).getByRole("alert")).toContainText("No pudimos guardar");
  await expect(sheet(page).getByLabel("Producto")).toHaveValue("Pan");

  await user.fail({});
  await save(page);
  await expect(row(page, "Pan")).toBeVisible();
});

test("a failed load is an error, not an empty history, and retrying recovers", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await newUser(request);
  await signIn(page, user.cookieValue, baseURL!);
  await user.fail({ listsRead: true });
  await page.goto("/lists");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "No pudimos cargar tus listas",
  );
  await expect(page.getByText("Todavía no hay listas")).toHaveCount(0);

  await user.fail({});
  await hydrated(page, "main button");
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(page.getByRole("heading", { name: "Todavía no hay listas" })).toBeVisible();
});

test("renames, imports a CSV and deletes a list", async ({ page, request, baseURL }) => {
  const user = await newUser(request);
  await signIn(page, user.cookieValue, baseURL!);
  await createList(page);

  await page.getByRole("button", { name: "Más opciones" }).click();
  await sheet(page).getByRole("button", { name: "Cambiar nombre" }).click();
  await sheet(page).getByLabel("Nombre de la lista").fill("Compra del mes");
  await sheet(page).getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compra del mes" })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Importar CSV" }).click();
  await (await chooser).setFiles({
    name: "lista.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'name,category,quantity,unit price,sub-total price,"Ana qty"\n"Arroz 1 kg","Almacén",2,1500,3000,2\n"Queso","Frescos",1,0,0,0',
    ),
  });
  await expect(row(page, "Arroz 1 kg")).toContainText("$ 3.000,00");
  await expect(row(page, "Queso")).toContainText("Sin precio");

  await page.getByRole("button", { name: "Más opciones" }).click();
  await sheet(page).getByRole("button", { name: "Borrar lista" }).click();
  await sheet(page).getByRole("button", { name: "Sí, borrar la lista" }).click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(page.getByRole("heading", { name: "Todavía no hay listas" })).toBeVisible();
});
