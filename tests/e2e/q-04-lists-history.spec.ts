import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-04 — lists, history, purchases and empty states (DEV-03 to DEV-05), beyond
 * what `lists.spec.ts`, `list-history.spec.ts` and `purchases.spec.ts` cover.
 *
 * The two-account tests check that the app asks the database as whoever is
 * signed in and carries nothing from one account to another. The stand-in keeps
 * each user's rows apart by itself, so they say nothing about row-level
 * security: `supabase/tests/rls_lists.sql` and `purchases.sql` cover that.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

type Failures = { listsRead?: boolean; listsWrite?: boolean };

async function newUser(request: APIRequestContext) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  const control = async (data: { fail?: Failures; holdProfileRead?: boolean }) => {
    const response = await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${id}`, { data });
    expect(response.ok()).toBe(true);
  };
  return {
    cookieValue,
    fail: (fail: Failures) => control({ fail }),
    /** The history page reads the profile first, so this keeps it loading. */
    holdHistory: (holdProfileRead: boolean) => control({ holdProfileRead }),
  };
}

async function signIn(page: Page, cookieValue: string, baseURL: string) {
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);
}

async function signedInPage(browser: Browser, request: APIRequestContext, baseURL: string) {
  const user = await newUser(request);
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, user.cookieValue, baseURL);
  return page;
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const dialog = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const alert = (page: Page) => page.getByRole("main").getByRole("alert");

async function createList(page: Page) {
  await page.goto("/lists");
  await hydrated(page);
  await button(page, "Crear una lista").click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(heading(page, "Tu lista está vacía")).toBeVisible();
  await hydrated(page);
}

async function addFirstProduct(page: Page, name: string, price: string) {
  await button(page, "Agregar un producto").click();
  await dialog(page).getByLabel("Producto").fill(name);
  await dialog(page).getByLabel("Precio unitario").fill(price);
  await button(page, "Guardar producto").click();
  await expect(row(page, name)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
}

async function rename(page: Page, name: string) {
  await button(page, "Más opciones").click();
  await button(page, "Cambiar nombre").click();
  await dialog(page).getByLabel("Nombre de la lista").fill(name);
  await button(page, "Guardar nombre").click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
}

async function recordPurchase(page: Page, date?: string) {
  await button(page, "Marcar como comprada").click();
  if (date) await dialog(page).getByLabel("Fecha de compra").fill(date);
  await button(page, "Sí, marcar como comprada").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();
}

async function goToHistory(page: Page) {
  await page.getByRole("link", { name: "Volver a tus listas" }).click();
  await expect(page).toHaveURL(/\/lists$/);
}

const archive = (rows: object[]) =>
  JSON.stringify([
    { id: "q04", name: "Compra vieja", savedAt: "2026-03-14T12:00:00Z", people: [], rows },
  ]);

const YERBA = { id: "r", name: "Yerba", category: "", quantity: 2, unitPrice: 1000, distribution: {} };

async function chooseArchive(page: Page, content: string) {
  // Enabled once React has read this browser's storage.
  await expect(button(page, "Importar archivo anterior")).toBeEnabled();
  await page.getByLabel("Archivo anterior", { exact: true }).setInputFiles({
    name: "grocery-sessions.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
}

test.describe("two accounts", () => {
  test("the second sees none of the first one's lists, purchases or people", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const ana = await newUser(request);
    await signIn(page, ana.cookieValue, baseURL!);
    await createList(page);
    await rename(page, "Compra privada de Ana");
    await addFirstProduct(page, "Yerba 1 kg", "6990");
    await button(page, "Personas").click();
    await dialog(page).getByLabel("Nombre de la persona").fill("Luis");
    await dialog(page).getByLabel("Nombre de la persona").press("Enter");
    await expect(button(page, "Quitar a Luis")).toBeVisible();
    await button(page, "Cerrar").click();
    await recordPurchase(page);
    const anasList = page.url();

    const beto = await signedInPage(browser, request, baseURL!);
    await beto.goto("/lists");
    await expect(heading(beto, "Todavía no hay listas")).toBeVisible();
    await expect(beto.getByText("Compra privada de Ana")).toHaveCount(0);

    await beto.goto(anasList);
    await expect(heading(beto, "No encontramos esta lista")).toBeVisible();
    await expect(beto.getByText("Yerba 1 kg")).toHaveCount(0);

    await createList(beto);
    await button(beto, "Personas").click();
    await expect(dialog(beto)).toContainText("Agregá personas para repartir");
    await expect(dialog(beto).getByText("Luis")).toHaveCount(0);
    await beto.context().close();

    // Nothing Beto did reaches Ana: one list in progress, one purchase.
    await goToHistory(page);
    await expect(page.getByRole("link", { name: /Compra privada de Ana.*1 producto/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Lista nueva/ })).toHaveCount(0);
    await expect(row(page, "Compra privada de Ana")).toContainText("$ 6.990,00");
  });

  test("each imports the same archive on its own", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    const ana = await newUser(request);
    await signIn(page, ana.cookieValue, baseURL!);
    await page.goto("/lists");
    await chooseArchive(page, archive([YERBA]));
    await button(page, "Importar 1 sesión").click();
    await expect(row(page, "Compra vieja")).toHaveCount(1);

    const beto = await signedInPage(browser, request, baseURL!);
    await beto.goto("/lists");
    await expect(heading(beto, "Todavía no hay listas")).toBeVisible();
    await chooseArchive(beto, archive([YERBA]));
    // Ana having imported it does not mark it as imported for Beto.
    await expect(button(beto, "Importar 1 sesión")).toBeEnabled();
    await expect(dialog(beto).getByText("Ya estaba importada")).toHaveCount(0);
    await button(beto, "Importar 1 sesión").click();
    await expect(row(beto, "Compra vieja")).toHaveCount(1);
    await beto.context().close();
  });
});

test.describe("purchases in the history", () => {
  test.beforeEach(async ({ page, request, baseURL }) => {
    const user = await newUser(request);
    await signIn(page, user.cookieValue, baseURL!);
    await createList(page);
    await addFirstProduct(page, "Leche 1 L", "2480");
  });

  test("a purchase outlives its list, and no longer links to it", async ({ page }) => {
    await recordPurchase(page, "2026-03-05");
    await goToHistory(page);
    const purchases = page.getByRole("table");
    await expect(purchases.getByRole("link", { name: "Lista nueva" })).toBeVisible();
    await purchases.getByRole("link", { name: "Lista nueva" }).click();
    await expect(row(page, "Leche 1 L")).toBeVisible();
    await hydrated(page);

    await button(page, "Más opciones").click();
    await button(page, "Borrar lista").click();
    await expect(dialog(page)).toContainText("Tus compras anteriores quedan en el historial.");
    await button(page, "Sí, borrar la lista").click();

    await expect(page).toHaveURL(/\/lists$/);
    await expect(page.getByText("No tenés listas en curso.")).toBeVisible();
    // Having history is not the same as being new here.
    await expect(heading(page, "Todavía no hay listas")).toHaveCount(0);
    await expect(row(page, "Lista nueva")).toContainText("05/03/2026");
    await expect(row(page, "Lista nueva")).toContainText("$ 2.480,00");
    await expect(page.getByRole("table").getByRole("link")).toHaveCount(0);
  });

  test("the same list bought twice is two purchases, newest date first", async ({ page }) => {
    await recordPurchase(page, "2026-04-10");
    // Recorded second, but bought earlier.
    await recordPurchase(page, "2026-02-10");
    await goToHistory(page);

    const rows = page.getByRole("table").getByRole("row");
    await expect(rows).toHaveCount(3); // header and two purchases
    await expect(rows.nth(1)).toContainText("10/04/2026");
    await expect(rows.nth(2)).toContainText("10/02/2026");
  });

  test("cancelling the confirmation records nothing", async ({ page }) => {
    await button(page, "Marcar como comprada").click();
    await button(page, "Cancelar").click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText("Guardamos la compra en tu historial.")).toHaveCount(0);

    await goToHistory(page);
    await expect(page.getByRole("link", { name: /Lista nueva/ })).toBeVisible();
    await expect(heading(page, "Compradas")).toHaveCount(0);
  });

  test("a blank date cannot be recorded", async ({ page }) => {
    await button(page, "Marcar como comprada").click();
    await dialog(page).getByLabel("Fecha de compra").fill("");

    await expect(dialog(page).getByRole("alert")).toContainText("Elegí una fecha");
    await expect(button(page, "Sí, marcar como comprada")).toBeDisabled();
  });

  test("on a phone, a purchase is a card with its date and total", async ({ page }) => {
    await recordPurchase(page, "2026-03-05");
    await page.setViewportSize({ width: 390, height: 844 });
    await goToHistory(page);

    const card = page
      .getByRole("region", { name: "Compradas" })
      .getByRole("listitem")
      .filter({ hasText: "Comprada el 5 mar" });
    await expect(card).toContainText("$ 2.480,00");
    await expect(page.getByRole("table")).toBeHidden();
  });
});

test.describe("empty, loading and error states", () => {
  let user: Awaited<ReturnType<typeof newUser>>;

  test.beforeEach(async ({ page, request, baseURL }) => {
    user = await newUser(request);
    await signIn(page, user.cookieValue, baseURL!);
  });

  test("an empty list cannot be bought, and is empty again once its last product goes", async ({
    page,
  }) => {
    await createList(page);
    await expect(button(page, "Marcar como comprada")).toHaveCount(0);

    await addFirstProduct(page, "Pan", "900");
    await expect(heading(page, "Tu lista está vacía")).toHaveCount(0);
    await expect(button(page, "Marcar como comprada")).toBeVisible();

    await button(page, "Pan").click();
    await button(page, "Quitar de la lista").click();
    await expect(heading(page, "Tu lista está vacía")).toBeVisible();
    await expect(button(page, "Marcar como comprada")).toHaveCount(0);
  });

  test("while the history loads it says so, without claiming it is empty", async ({ page }) => {
    await user.holdHistory(true);
    try {
      await page.goto("/lists", { waitUntil: "commit" });
      await expect(page.getByRole("status")).toContainText("Buscando tus listas");
      await expect(heading(page, "Todavía no hay listas")).toHaveCount(0);
    } finally {
      await user.holdHistory(false);
    }
    await expect(heading(page, "Todavía no hay listas")).toBeVisible();
    await expect(page.getByText("Buscando tus listas")).toHaveCount(0);
  });

  async function failToOpenAList(page: Page) {
    await createList(page);
    await addFirstProduct(page, "Pan", "900");
    await user.fail({ listsRead: true });
    await page.reload();
    await expect(alert(page)).toContainText("No pudimos abrir tu lista");
  }

  test("a list that fails to open is an error, not a missing or empty list", async ({ page }) => {
    await failToOpenAList(page);
    await expect(heading(page, "No encontramos esta lista")).toHaveCount(0);
    await expect(heading(page, "Tu lista está vacía")).toHaveCount(0);

    await user.fail({});
    await page.reload();
    await expect(row(page, "Pan")).toBeVisible();
  });

  // DED-53: the refresh behind this button sometimes never commits (7 of 160
  // runs), leaving the button disabled. Turn back on when the bug is fixed.
  test.fixme("retrying a list that failed to open brings it back", async ({ page }) => {
    await failToOpenAList(page);
    await user.fail({});
    await hydrated(page);
    await button(page, "Intentar de nuevo").click();
    await expect(row(page, "Pan")).toBeVisible();
  });

  test("a list that cannot be created says so and can be retried", async ({ page }) => {
    await page.goto("/lists");
    await hydrated(page);
    await user.fail({ listsWrite: true });
    await button(page, "Crear una lista").click();
    await expect(alert(page)).toContainText("No pudimos crear la lista");
    await expect(page).toHaveURL(/\/lists$/);

    await user.fail({});
    await button(page, "Crear una lista").click();
    await expect(heading(page, "Tu lista está vacía")).toBeVisible();
  });

  test("a list that cannot be deleted stays, and says why", async ({ page }) => {
    await createList(page);
    await user.fail({ listsWrite: true });
    await button(page, "Más opciones").click();
    await button(page, "Borrar lista").click();
    await button(page, "Sí, borrar la lista").click();
    await expect(dialog(page).getByRole("alert")).toContainText("No pudimos borrar la lista");

    await user.fail({});
    await button(page, "Sí, borrar la lista").click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(heading(page, "Todavía no hay listas")).toBeVisible();
  });

  test("an address that is no list leads back to the history", async ({ page }) => {
    await page.goto("/lists/not-a-list");
    await expect(heading(page, "No encontramos esta lista")).toBeVisible();

    await page.getByRole("link", { name: "Ir a mis listas" }).click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(heading(page, "Todavía no hay listas")).toBeVisible();
  });

  test("an archive with no products imports nothing and says so", async ({ page }) => {
    await page.goto("/lists");
    await chooseArchive(page, archive([]));

    await expect(alert(page)).toContainText("Ese archivo no tiene sesiones con productos.");
    await expect(dialog(page)).toHaveCount(0);
    await expect(heading(page, "Todavía no hay listas")).toBeVisible();
  });
});
