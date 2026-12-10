import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { monthName } from "../../app/(shopping)/suggested/_lib/season";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-09 — full regression. The other specs cover each feature on its own, mostly
 * from seeded rows. These follow one account across all of them, so what one
 * screen writes is what the next one reads.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);
}

/** The same product, by barcode, in both stores. */
async function stockBoth(
  request: APIRequestContext,
  name: string,
  dino: number,
  carrefour: number,
) {
  const barcode = `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [
      { store: "dino", name, price: dino, barcode, storeProductId: `dino-${barcode}` },
      { store: "carrefour", name, price: carrefour, barcode, storeProductId: `carrefour-${barcode}` },
    ],
  });
  expect(response.ok()).toBe(true);
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    // Not `main button`: the suggested list's button sits below `main`.
    const element = document.querySelector("button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const LIST_URL = /\/lists\/[0-9a-f-]{36}$/;

/** The month after this one on Córdoba's calendar, 1 to 12. */
function nextMonth() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Cordoba",
  }).format(new Date());
  return (Number(today.slice(5, 7)) % 12) + 1;
}

test("one account goes from an empty history to a second month's list", async ({
  page,
  request,
  baseURL,
}) => {
  // A made-up word, so the store search only finds this test's product.
  const word = `zq${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
  const asked = `Yerba ${word}`;
  const product = `Yerba ${word} 1 kg`;
  await stockBoth(request, product, 6990, 6150);
  await signIn(page, request, baseURL!);

  await test.step("create a list and add a product", async () => {
    await page.goto("/lists");
    await expect(heading(page, "Todavía no hay listas")).toBeVisible();
    await hydrated(page);
    await button(page, "Crear una lista").click();
    await expect(heading(page, "Tu lista está vacía")).toBeVisible();
    await hydrated(page);
    await button(page, "Agregar un producto").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Producto").fill(asked);
    await dialog.getByRole("button", { name: "Guardar producto" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: asked })).toBeVisible();
  });
  const firstList = page.url();

  await test.step("price it and choose the cheaper product", async () => {
    await button(page, "Poner precio a la lista").click();
    await expect(page.getByText("1 de 1 productos con precio")).toBeVisible();
    await page.getByRole("link", { name: "Elegir productos" }).click();
    await region(page, "Más baratos").getByRole("button").filter({ hasText: word }).click();
    await page
      .getByRole("complementary", { name: "Resumen" })
      .getByRole("button", { name: "Usar este producto" })
      .click();
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 6.150,00");
  });

  await test.step("mark the list as purchased", async () => {
    await page.goto(firstList);
    await expect(page.getByRole("row").filter({ hasText: asked })).toContainText("$ 6.150,00");
    await hydrated(page);
    await button(page, "Marcar como comprada").click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, marcar como comprada" }).click();
    await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();
  });

  await test.step("the dashboard counts the purchase", async () => {
    await page.goto("/lists");
    await link(page, "Estadísticas").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("listitem").filter({ hasText: asked }).filter({ hasText: "$ 6.150,00" }).first(),
    ).toBeVisible();
  });

  await test.step("one list does not make a favorite yet", async () => {
    await page.goto("/lists");
    await link(page, "Favoritos").click();
    await expect(heading(page, "Todavía no hay favoritos")).toBeVisible();
  });

  await test.step("the suggested list starts the next one from that purchase", async () => {
    await page.goto("/lists");
    await page.getByRole("link", { name: /Lista sugerida/ }).click();
    await expect(page.getByRole("radio", { name: /Tu última lista/ })).toBeChecked();
    await hydrated(page);
    await button(page, "Crear lista con 1 producto").click();
    await expect(page).toHaveURL(LIST_URL);
    await expect(heading(page, `Compra de ${monthName(nextMonth())}`)).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: asked })).toBeVisible();
  });
  const secondList = page.url();
  expect(secondList).not.toBe(firstList);

  await test.step("the remembered product is applied, and becomes a favorite", async () => {
    await page.goto(`${secondList}/choose`);
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 6.150,00");
    await page.goto(secondList);
    await expect(page.getByRole("row").filter({ hasText: asked })).toContainText("$ 6.150,00");

    await page.goto("/favorites");
    const favorite = page.getByRole("article", { name: product, exact: true });
    await expect(favorite).toContainText("Elegido en 2 listas");
    await expect(favorite).toContainText("$ 6.150,00");
  });

  await test.step("the history has both the new list and the purchase", async () => {
    await page.goto("/lists");
    await expect(
      page.getByRole("link", { name: new RegExp(`Compra de ${monthName(nextMonth())}`) }),
    ).toBeVisible();
    await expect(heading(page, "Compradas")).toBeVisible();
  });
});

test("a new account gets an empty state, not an error, on every data page", async ({
  page,
  request,
  baseURL,
}) => {
  await signIn(page, request, baseURL!);

  for (const [path, title] of [
    ["/lists", "Todavía no hay listas"],
    ["/favorites", "Todavía no hay favoritos"],
    ["/dashboard", "Todavía no hay compras"],
    ["/suggested", "Todavía no hay información suficiente para sugerirte una lista."],
  ]) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    // Next.js keeps an empty alert region on every page to announce navigation.
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
});

test("signing out locks every page again", async ({ page, request, baseURL }) => {
  await signIn(page, request, baseURL!);
  await page.goto("/lists");
  await link(page, "Perfil").click();
  await expect(page.getByLabel("Nombre")).toHaveValue("Ana Gómez");
  await hydrated(page);
  await button(page, "Cerrar sesión").click();
  await expect(page).toHaveURL(/\/login$/);

  for (const path of ["/lists", "/favorites", "/dashboard", "/suggested", "/profile"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`);
    await expect(button(page, "Continuar con Google")).toBeVisible();
  }
});
