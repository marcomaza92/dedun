import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { defaultFactor, monthName } from "../../app/(shopping)/suggested/_lib/season";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/** The suggested list for next month (DEV-13, PTS section 9). */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);

  const headers = { authorization: `Bearer ${access_token}` };
  const rest = (path: string) => `${FAKE_SUPABASE_URL}/rest/v1/${path}`;
  return {
    async insert(table: string, data: object): Promise<string> {
      const response = await request.post(rest(table), { headers, data });
      expect(response.ok()).toBe(true);
      return ((await response.json()) as { id: string }[])[0].id;
    },
    async read<T>(table: string): Promise<T[]> {
      const response = await request.get(rest(table), { headers });
      expect(response.ok()).toBe(true);
      return (await response.json()) as T[];
    },
    async fail(fail: { listsRead?: boolean; listsWrite?: boolean }) {
      const response = await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${id}`, {
        data: { fail },
      });
      expect(response.ok()).toBe(true);
    },
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function bought(user: User, days: number, lines: [name: string, quantity: number][]) {
  const purchase = await user.insert("purchases", {
    name: "Compra",
    purchased_at: daysAgo(days),
  });
  for (const [name, quantity] of lines) {
    await user.insert("purchase_lines", { purchase_id: purchase, name, quantity });
  }
}

/** Every 28 days, so the next one always falls within next month. */
async function monthlyHistory(user: User) {
  for (const days of [56, 28]) {
    await bought(user, days, [
      ["Gaseosa cola 2,25 l", 10],
      ["Leche entera 1 l", 8],
    ]);
  }
}

/** The month after this one in Córdoba, as the app counts it. */
function nextMonth(): number {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Cordoba",
  }).format(new Date());
  return (Number(today.slice(5, 7)) % 12) + 1;
}

const suggestedSoda = (factor: number) => String(Math.round((10 * Math.round(factor * 100)) / 100));

const card = (page: Page, name: string) => page.getByRole("article", { name });
const quantity = (page: Page, name: string) => card(page, name).getByRole("status");

test("without purchases it explains how to start", async ({ page, request, baseURL }) => {
  await signIn(page, request, baseURL!);
  await page.goto("/suggested");

  await expect(
    page.getByRole("heading", {
      name: "Todavía no hay información suficiente para sugerirte una lista.",
    }),
  ).toBeVisible();
  await expect(page.getByText("Marcá una lista como comprada para empezar.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ir a mis listas" })).toHaveAttribute(
    "href",
    "/lists",
  );
});

test("each suggestion shows its reason, and the list is created as edited", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  await monthlyHistory(user);
  const month = nextMonth();

  await page.goto("/lists");
  await page.getByRole("link", { name: /Lista sugerida/ }).click();

  await expect(
    page.getByRole("heading", { name: `Para ${monthName(month)} · 2 productos` }),
  ).toBeVisible();
  await expect(card(page, "Leche entera 1 l")).toContainText(/La comprás cada 28 días y te toca el/);
  await expect(card(page, "Leche entera 1 l")).toContainText("Solés llevar 8.");
  await expect(quantity(page, "Gaseosa cola 2,25 l")).toHaveText(
    suggestedSoda(defaultFactor("Bebidas", month)),
  );

  await page.getByRole("button", { name: "Sumar: Cantidad de Leche entera 1 l" }).click();
  await expect(quantity(page, "Leche entera 1 l")).toHaveText("9");
  await page.getByRole("button", { name: "Quitar Gaseosa cola 2,25 l" }).click();
  await page.getByRole("button", { name: "Crear lista con 1 producto" }).click();

  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { name: `Compra de ${monthName(month)}` }),
  ).toBeVisible();
  const items = await user.read<{ name: string; quantity: number }>("list_items");
  expect(items.map(({ name, quantity }) => [name, Number(quantity)])).toEqual([
    ["Leche entera 1 l", 9],
  ]);
});

test("season factors can be edited, are kept, and can be reset", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  await monthlyHistory(user);
  const month = nextMonth();
  const initial = defaultFactor("Bebidas", month);
  const edit = page.getByRole("button", { name: /^Editar( ajustes)?$/ });

  await page.goto("/suggested");
  await edit.click();
  await expect(page.getByRole("heading", { name: "Temporada" })).toBeVisible();
  const more = page.getByRole("button", { name: "Sugerir más: Bebidas" });
  await more.click();
  await more.click();
  await page.getByRole("button", { name: "Guardar ajustes" }).click();

  await expect(quantity(page, "Gaseosa cola 2,25 l")).toHaveText(suggestedSoda(initial + 0.2));
  await page.reload();
  await expect(quantity(page, "Gaseosa cola 2,25 l")).toHaveText(suggestedSoda(initial + 0.2));
  expect(await user.read("season_rules")).toHaveLength(1);

  await edit.click();
  await page.getByRole("button", { name: "Volver a los valores iniciales" }).click();
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(quantity(page, "Gaseosa cola 2,25 l")).toHaveText(suggestedSoda(initial));
  await expect.poll(async () => (await user.read("season_rules")).length).toBe(0);
});

test("a failed save keeps the changes on screen", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await monthlyHistory(user);
  await page.goto("/suggested?view=season");
  const group = page.getByRole("group", { name: "Infusiones" });
  const before = await group.innerText();
  await group.getByRole("button", { name: "Sugerir más: Infusiones" }).click();

  await user.fail({ listsWrite: true });
  await page.getByRole("button", { name: "Guardar ajustes" }).click();

  await expect(page.getByText("No pudimos guardar los ajustes")).toBeVisible();
  expect(await group.innerText()).not.toBe(before);
});

test("with one purchase it offers to start from it", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await bought(user, 3, [
    ["Leche", 2],
    ["Yerba", 1],
  ]);
  await page.goto("/suggested");

  await expect(page.getByText("Todavía no sabemos cada cuánto comprás.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Tu última lista/ })).toBeChecked();
  await page.getByRole("button", { name: "Crear lista con 2 productos" }).click();

  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect.poll(async () => (await user.read("list_items")).length).toBe(2);
});

/** The built-in "Maple" of the stand-in. */
const MAPLE = "00000000-0000-4000-8000-000000000002";

test("starting from the last purchase keeps its measures", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  const purchase = await user.insert("purchases", { name: "Compra", purchased_at: daysAgo(3) });
  await user.insert("purchase_lines", {
    purchase_id: purchase,
    name: "Huevos",
    quantity: 2,
    measure_id: MAPLE,
  });
  await page.goto("/suggested");
  await page.getByRole("button", { name: "Crear lista con 1 producto" }).click();

  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  const items = await user.read<{ name: string; measure_id: string | null }>("list_items");
  expect(items.map((item) => [item.name, item.measure_id])).toEqual([["Huevos", MAPLE]]);
});

test("a failed load is not shown as missing information", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await monthlyHistory(user);
  await user.fail({ listsRead: true });
  await page.goto("/suggested");

  await expect(page.getByText("No pudimos armar tu lista sugerida")).toBeVisible();
  await expect(page.getByText("Todavía no hay información suficiente")).toHaveCount(0);

  await user.fail({});
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(card(page, "Leche entera 1 l")).toBeVisible();
});
