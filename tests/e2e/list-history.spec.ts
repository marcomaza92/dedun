import { expect, test, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-04 — the shared empty state, as used by the list history on /lists.
 * Lists live in the database (a failed load is covered in `lists.spec.ts`);
 * importing the old calculator's archive is covered in `purchases.spec.ts`.
 */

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
const importLink = (page: Page) =>
  page.getByRole("button", { name: "Importar archivo anterior" });

const store = (page: Page, value: string) =>
  page.addInitScript(([key, raw]) => localStorage.setItem(key, raw), [STORAGE_KEY, value]);

test("with no saved lists, invites creating the first one", async ({ page }) => {
  await page.goto("/lists");

  await expect(emptyTitle(page)).toBeVisible();
  await expect(page.getByText("Tu historial de compras va a aparecer acá.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear una lista" })).toBeVisible();
  await expect(importLink(page)).toBeVisible();
});

test("says so when the old sessions cannot be read", async ({ page }) => {
  await store(page, "{not json");
  await page.goto("/lists");

  await expect(page.getByText("No pudimos leer el archivo anterior")).toBeVisible();
  // A file can still be chosen.
  await expect(importLink(page)).toBeEnabled();
});
