import { expect, test, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/** DEV-04 — the shared empty state, as used by the list history on /lists. */

const STORAGE_KEY = "dedun:grocery-sessions";

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

test.beforeEach(async ({ page, request, baseURL }) => {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { cookieValue } = await created.json();
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL! }]);
});

const emptyTitle = (page: Page) =>
  page.getByRole("heading", { level: 2, name: "Todavía no hay listas" });

const store = (page: Page, value: string) =>
  page.addInitScript(([key, raw]) => localStorage.setItem(key, raw), [STORAGE_KEY, value]);

test("with no saved lists, invites creating the first one", async ({ page }) => {
  await page.goto("/lists");

  await expect(emptyTitle(page)).toBeVisible();
  await expect(page.getByText("Tu historial de compras va a aparecer acá.")).toBeVisible();

  await page.getByRole("button", { name: "Crear una lista" }).click();
  await expect(emptyTitle(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Nombre", exact: true })).toHaveCount(1);
});

test("with a saved list, shows the history instead", async ({ page }) => {
  await store(
    page,
    JSON.stringify([
      { id: "a", name: "Compra de marzo", savedAt: "2026-03-01T12:00:00Z", people: [], rows: [] },
    ]),
  );
  await page.goto("/lists");

  await expect(page.getByText("Compra de marzo")).toBeVisible();
  await expect(emptyTitle(page)).toHaveCount(0);
});

test("when saved lists cannot be read, shows an error and not the empty state", async ({
  page,
}) => {
  await store(page, "{not json");
  await page.goto("/lists");

  await expect(page.getByText("No pudimos cargar tus listas")).toBeVisible();
  await expect(emptyTitle(page)).toHaveCount(0);
});

test("before the browser has read the history, shows loading and not the empty state", async ({
  browser,
  baseURL,
  context,
}) => {
  // Without scripts the page stays as the server sent it.
  const noScript = await browser.newContext({ baseURL, javaScriptEnabled: false });
  await noScript.addCookies(await context.cookies());
  const page = await noScript.newPage();
  await page.goto("/lists");

  await expect(page.getByText("Buscando tus listas…")).toBeVisible();
  await expect(emptyTitle(page)).toHaveCount(0);
  await noScript.close();
});
