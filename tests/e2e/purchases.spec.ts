import { expect, test, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-05 — recording purchases and importing the old calculator's archive,
 * against the local Supabase stand-in. The database function itself is checked
 * by `supabase/tests/purchases.sql`.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

let fail: (fail: { listsWrite?: boolean }) => Promise<unknown>;

test.beforeEach(async ({ page, request, baseURL }) => {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { id, cookieValue } = await created.json();
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL! }]);
  fail = (value) =>
    request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${id}`, { data: { fail: value } });
});

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const dialog = (page: Page) => page.getByRole("dialog");
const purchase = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const markPurchased = (page: Page) =>
  page.getByRole("button", { name: "Marcar como comprada", exact: true }).click();
const confirm = (page: Page) =>
  dialog(page).getByRole("button", { name: "Sí, marcar como comprada" }).click();

/** A list with one priced product and one without a price. */
async function listWithProducts(page: Page) {
  await page.goto("/lists");
  await hydrated(page);
  await page.getByRole("button", { name: "Crear una lista" }).click();
  await expect(page.getByRole("heading", { name: "Tu lista está vacía" })).toBeVisible();
  await hydrated(page);
  await page.getByRole("button", { name: "Agregar un producto" }).click();
  await dialog(page).getByLabel("Producto").fill("Leche 1 L");
  await dialog(page).getByLabel("Precio unitario").fill("2480");
  await dialog(page).getByRole("button", { name: "Guardar producto" }).click();
  const quickAdd = page.getByRole("textbox", { name: "Agregar un producto" });
  await quickAdd.fill("Huevos");
  await quickAdd.press("Enter");
  await expect(page.getByRole("row").filter({ hasText: "Huevos" })).toBeVisible();
}

test("a purchase keeps its prices, name and date after the list is edited", async ({ page }) => {
  await listWithProducts(page);

  await markPurchased(page);
  await expect(dialog(page)).toContainText("2 productos");
  await expect(dialog(page)).toContainText("$ 2.480,00");
  await expect(dialog(page)).toContainText("1 producto se guarda sin precio.");
  await dialog(page).getByLabel("Fecha de compra").fill("2026-03-05");
  await dialog(page).getByText("Carrefour").click();
  await expect(dialog(page).getByRole("radio", { name: "Carrefour" })).toBeChecked();
  await confirm(page);
  await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);

  // Change a price and the name of the list.
  await page.getByRole("button", { name: "Leche 1 L", exact: true }).click();
  await dialog(page).getByLabel("Precio unitario").fill("9999");
  await dialog(page).getByRole("button", { name: "Guardar producto" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Más opciones" }).click();
  await dialog(page).getByRole("button", { name: "Cambiar nombre" }).click();
  await dialog(page).getByRole("textbox").fill("Compra de abril");
  await dialog(page).getByRole("textbox").press("Enter");
  await expect(page.getByRole("heading", { name: "Compra de abril" })).toBeVisible();

  await page.getByRole("link", { name: "Volver a tus listas" }).click();
  await expect(page.getByRole("link", { name: /Compra de abril/ })).toContainText("$ 9.999,00");
  await expect(purchase(page, "Lista nueva")).toContainText("05/03/2026");
  await expect(purchase(page, "Lista nueva")).toContainText("$ 2.480,00");
});

test("a purchase that cannot be saved says so and can be retried", async ({ page }) => {
  await listWithProducts(page);
  await markPurchased(page);

  await fail({ listsWrite: true });
  await confirm(page);
  await expect(dialog(page).getByRole("alert")).toContainText("No pudimos guardar la compra");

  await fail({});
  await confirm(page);
  await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();
});

test("a future date cannot be recorded", async ({ page }) => {
  await listWithProducts(page);
  await markPurchased(page);

  await dialog(page).getByLabel("Fecha de compra").fill("2099-01-01");

  await expect(dialog(page).getByRole("alert")).toContainText("que no sea futura");
  await expect(
    dialog(page).getByRole("button", { name: "Sí, marcar como comprada" }),
  ).toBeDisabled();
});

const session = (id: string, name: string, savedAt: string, unitPrice: number) => ({
  id,
  name,
  savedAt,
  people: [],
  rows: [{ id: "r", name: "Yerba", category: "", quantity: 2, unitPrice, distribution: {} }],
});

const ARCHIVE = JSON.stringify([
  session("a", "Compra de marzo", "2026-03-14T12:00:00Z", 1000),
  session("b", "Compra de abril", "2026-04-11T12:00:00Z", 1500),
]);

const openImport = (page: Page) =>
  page.getByRole("button", { name: "Importar archivo anterior" }).click();
const chooseFile = (page: Page, content: string) =>
  page.getByLabel("Archivo anterior", { exact: true }).setInputFiles({
    name: "grocery-sessions.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });

test("imports the sessions saved in this browser, with confirmed dates", async ({ page }) => {
  await page.addInitScript(
    (raw) => localStorage.setItem("dedun:grocery-sessions", raw),
    ARCHIVE,
  );
  await page.goto("/lists");
  await openImport(page);

  await expect(dialog(page)).toContainText("Encontramos 2 sesiones en este navegador.");
  await expect(dialog(page)).toContainText("1 producto · $ 3.000,00");
  await dialog(page).getByLabel("Fecha de compra de Compra de marzo").fill("2026-03-02");
  await dialog(page).getByRole("checkbox", { name: /Compra de abril/ }).uncheck();
  await dialog(page).getByRole("button", { name: "Importar 1 sesión" }).click();

  await expect(page.getByText("Importaste 1 compra.")).toBeVisible();
  await expect(purchase(page, "Compra de marzo")).toContainText("02/03/2026");
  await expect(purchase(page, "Compra de marzo")).toContainText("$ 2.000,00");
  await expect(purchase(page, "Compra de abril")).toHaveCount(0);

  // The one already there is not offered again.
  await openImport(page);
  await expect(dialog(page)).toContainText("Ya estaba importada");
  await dialog(page).getByRole("button", { name: "Importar 1 sesión" }).click();
  await expect(purchase(page, "Compra de abril")).toContainText("11/04/2026");
  await expect(purchase(page, "Compra de marzo")).toHaveCount(1);
});

test("imports an exported file", async ({ page }) => {
  await page.goto("/lists");
  await expect(page.getByRole("button", { name: "Importar archivo anterior" })).toBeEnabled();
  await chooseFile(page, ARCHIVE);

  await expect(dialog(page)).toContainText("Encontramos 2 sesiones en grocery-sessions.json.");
  await dialog(page).getByRole("button", { name: "Importar 2 sesiones" }).click();

  await expect(page.getByText("Importaste 2 compras.")).toBeVisible();
  await expect(purchase(page, "Compra de marzo")).toBeVisible();
  await expect(purchase(page, "Compra de abril")).toBeVisible();
});

test("a failed import keeps the preview open to try again", async ({ page }) => {
  await page.goto("/lists");
  await expect(page.getByRole("button", { name: "Importar archivo anterior" })).toBeEnabled();
  await chooseFile(page, ARCHIVE);

  await fail({ listsWrite: true });
  await dialog(page).getByRole("button", { name: "Importar 2 sesiones" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("No pudimos importar 2 sesiones");

  await fail({});
  await dialog(page).getByRole("button", { name: "Importar 2 sesiones" }).click();
  await expect(page.getByText("Importaste 2 compras.")).toBeVisible();
});

test("says so when the file is not an archive", async ({ page }) => {
  await page.goto("/lists");
  await expect(page.getByRole("button", { name: "Importar archivo anterior" })).toBeEnabled();
  await chooseFile(page, "name,price\nleche,10");

  await expect(page.getByText("Ese archivo no es un archivo de la calculadora anterior.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});
