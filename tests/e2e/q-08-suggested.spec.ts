import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { defaultFactor, monthName } from "../../app/(shopping)/suggested/_lib/season";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-08 — the suggested list (DEV-13), beyond what `suggested.spec.ts` covers.
 * Dates are built around next month, so the expected figures hold on any day.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in Córdoba, whose calendar the app follows. */
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Cordoba" }).format(new Date());

const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const daysAgo = (days: number) => shift(today(), -days);

/** The month being suggested, 1 to 12. */
const nextMonth = () => (Number(today().slice(5, 7)) % 12) + 1;

function firstOfNextMonth() {
  const [year, month] = today().split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Line = { name: string; quantity: number; category?: string; product_id?: string };

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);

  const rest = (path: string) => `${FAKE_SUPABASE_URL}/rest/v1/${path}`;
  const post = async (path: string, data: object, token = access_token) => {
    const response = await request.post(rest(path), {
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const insert = async (table: string, data: object, token?: string) =>
    ((await post(table, data, token)) as { id: string }[])[0].id;
  const control = async (data: object) => {
    const response = await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${id}`, { data });
    expect(response.ok()).toBe(true);
  };

  return {
    id,
    insert,
    control,
    async read<T>(table: string): Promise<T[]> {
      const response = await request.get(rest(table), {
        headers: { authorization: `Bearer ${access_token}` },
      });
      expect(response.ok()).toBe(true);
      return (await response.json()) as T[];
    },
    async buy(date: string, lines: Line[]) {
      await post("rpc/create_purchase", {
        p_name: "Compra",
        p_purchased_at: date,
        p_store: "dino",
        p_source_list_id: null,
        p_import_key: null,
        p_lines: lines.map((line) => ({ unit_price: null, ...line })),
      });
    },
    /** The user's own season factor for the suggested month. */
    async factor(category: string, factor: number) {
      await insert("season_rules", { owner_id: id, category, month: nextMonth(), factor });
    },
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** Bought every 28 days, which always puts the next one within next month. */
async function monthly(user: User, lines: Line[]) {
  for (const days of [56, 28]) await user.buy(daysAgo(days), lines);
}

const card = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const quantity = (page: Page, name: string) => card(page, name).getByRole("status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const suggestions = (page: Page, count: string) =>
  page.getByRole("heading", { name: `Para ${monthName(nextMonth())} · ${count}`, exact: true });
/** "Editar" on a phone, "Editar ajustes" on a wide screen. */
const edit = (page: Page) => page.getByRole("button", { name: /^Editar( ajustes)?$/ });
const factorRow = (page: Page, category: string) =>
  page.getByRole("group", { name: category, exact: true });

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

async function open(page: Page, path = "/suggested") {
  await page.goto(path);
  await hydrated(page);
}

test.describe("what gets suggested", () => {
  test("gives the exact reason, with the usual quantity of the last three purchases", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    // Every 35 days, the latest 35 days before the 1st of next month, so the
    // next one is due exactly on that 1st.
    for (const [intervals, bought] of [
      [4, 100],
      [3, 2],
      [2, 9],
      [1, 4],
    ] as const) {
      await user.buy(shift(firstOfNextMonth(), -35 * intervals), [
        { name: "Leche entera 1 l", quantity: bought },
      ]);
    }

    await page.goto("/suggested");

    // The median of 2, 9 and 4; the 100 is the fourth last and no longer counts.
    await expect(card(page, "Leche entera 1 l")).toContainText(
      `La comprás cada 35 días y te toca el 1 de ${monthName(nextMonth())}. Solés llevar 4.`,
    );
    await expect(quantity(page, "Leche entera 1 l")).toHaveText("4");
  });

  test("leaves out what was bought once, given up, or is not due yet", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Yerba", quantity: 1 }]);
    await user.buy(daysAgo(3), [{ name: "Comprado una vez", quantity: 1 }]);
    // Weekly, but not for three months.
    await user.buy(daysAgo(100), [{ name: "Abandonado", quantity: 1 }]);
    await user.buy(daysAgo(93), [{ name: "Abandonado", quantity: 1 }]);
    // Every 200 days, bought yesterday: the next one is more than six months off.
    await user.buy(daysAgo(201), [{ name: "Muy de vez en cuando", quantity: 1 }]);
    await user.buy(daysAgo(1), [{ name: "Muy de vez en cuando", quantity: 1 }]);

    await page.goto("/suggested");

    await expect(suggestions(page, "1 producto")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(card(page, "Yerba")).toBeVisible();
  });

  test("applies the user's season factors, in whole units and never below one", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    // A name that says nothing: only the store's category makes it a drink.
    const manaos = await user.insert(
      "products",
      { name: "Manaos cola", category: "Gaseosas", barcode: null },
      "fake-service-key",
    );
    await monthly(user, [
      { name: "Manaos cola", quantity: 10, product_id: manaos },
      { name: "Harina 000", quantity: 5 },
      { name: "Arroz largo fino", quantity: 1 },
      { name: "Detergente", quantity: 3 },
    ]);
    await user.factor("Bebidas", 1.5);
    await user.factor("Harinas", 0.7);
    await user.factor("Arroz y fideos", 0.1);

    await page.goto("/suggested");

    // 10 × 1.5.
    await expect(quantity(page, "Manaos cola")).toHaveText("15");
    await expect(card(page, "Manaos cola")).toContainText("15 en vez de 10");
    // 5 × 0.7 is 3.5, which rounds up.
    await expect(quantity(page, "Harina 000")).toHaveText("4");
    await expect(card(page, "Harina 000")).toContainText("4 en vez de 5");
    // 1 × 0.1 rounds to none, so one is suggested and nothing is said to change.
    await expect(quantity(page, "Arroz largo fino")).toHaveText("1");
    await expect(card(page, "Arroz largo fino")).not.toContainText("en vez de");
    // No season category.
    await expect(quantity(page, "Detergente")).toHaveText("3");
    await expect(card(page, "Detergente")).not.toContainText("en vez de");
  });
});

test.describe("editing the suggestion", () => {
  test("stops at one, and removing everything can be undone", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Detergente", quantity: 2 }]);
    await open(page);
    const less = button(page, "Restar: Cantidad de Detergente");

    await less.click();
    await expect(quantity(page, "Detergente")).toHaveText("1");
    await expect(less).toBeDisabled();

    await button(page, "Quitar Detergente").click();
    await expect(page.getByText("Quitaste todas las sugerencias.")).toBeVisible();
    await expect(suggestions(page, "0 productos")).toBeVisible();
    await expect(button(page, "Crear lista")).toBeDisabled();

    await button(page, "Volver a mostrarlas").click();
    // The quantity chosen before removing it is still there.
    await expect(quantity(page, "Detergente")).toHaveText("1");
    await expect(button(page, "Crear lista con 1 producto")).toBeEnabled();
  });

  test("keeps hand edits after a visit to the season factors", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [
      { name: "Detergente", quantity: 2 },
      { name: "Esponja", quantity: 1 },
    ]);
    await open(page);
    await button(page, "Sumar: Cantidad de Detergente").click();
    await button(page, "Quitar Esponja").click();

    await edit(page).click();
    await expect(page).toHaveURL(/\/suggested\?view=season$/);
    await page.goBack();

    await expect(page).toHaveURL(/\/suggested$/);
    await expect(quantity(page, "Detergente")).toHaveText("3");
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  test("a list that could not be created keeps the edits and can be retried", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Detergente", quantity: 2, category: "Limpieza" }]);
    await open(page);
    await button(page, "Sumar: Cantidad de Detergente").click();

    await user.control({ fail: { listsWrite: true } });
    await button(page, "Crear lista con 1 producto").click();

    await expect(page.getByText("No pudimos crear la lista")).toBeVisible();
    await expect(quantity(page, "Detergente")).toHaveText("3");
    expect(await user.read("lists")).toHaveLength(0);

    await user.control({ fail: {} });
    await button(page, "Crear lista con 1 producto").click();

    await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
    expect(await user.read("lists")).toHaveLength(1);
    const items = await user.read<{ name: string; category: string; quantity: number }>(
      "list_items",
    );
    expect(
      items.map((item) => [item.name, item.category, Number(item.quantity)]),
    ).toEqual([["Detergente", "Limpieza", 3]]);
  });

  // BUG-05 (DED-56): two maples of eggs must not come back as two eggs.
  test("the new list keeps the measure the product was bought in", async ({
    page,
    request,
    baseURL,
  }) => {
    const MAPLE = "00000000-0000-4000-8000-000000000002";
    const user = await signIn(page, request, baseURL!);
    await user.buy(daysAgo(28), [{ name: "Huevos", quantity: 2 }]);
    const list = await user.insert("lists", { name: "Quincena" });
    await user.insert("list_items", {
      list_id: list,
      name: "Huevos",
      quantity: 2,
      measure_id: MAPLE,
    });
    // The wide layout has a "Medida" column.
    const measure = page
      .getByRole("row", { name: /Huevos/ })
      .getByRole("cell", { name: "Maple", exact: true });
    await open(page, `/lists/${list}`);
    await expect(measure).toBeVisible();
    await button(page, "Marcar como comprada").click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, marcar como comprada" }).click();
    await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();

    await open(page);
    await expect(card(page, "Huevos")).toContainText("Solés llevar 2 (Maple).");
    await button(page, "Crear lista con 1 producto").click();
    await expect(
      page.getByRole("heading", { name: `Compra de ${monthName(nextMonth())}` }),
    ).toBeVisible();

    await expect(measure).toBeVisible();
  });
});

test.describe("season factors", () => {
  test("goes round the year and saves changes to several months at once", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Yerba", quantity: 10 }]);
    const first = nextMonth();
    const second = (first % 12) + 1;
    const heading = (month: number) =>
      page.getByRole("heading", { name: capitalize(monthName(month)), exact: true });
    await open(page, "/suggested?view=season");

    for (let step = 1; step <= 12; step++) {
      await button(page, "Mes siguiente").click();
      await expect(heading(((first - 1 + step) % 12) + 1)).toBeVisible();
    }

    await button(page, "Sugerir más: Infusiones").click();
    await button(page, "Mes siguiente").click();
    await button(page, "Sugerir menos: Harinas").click();
    await button(page, "Mes anterior").click();
    await expect(heading(first)).toBeVisible();
    await button(page, "Guardar ajustes").click();

    await expect(page).toHaveURL(/\/suggested$/);
    const rules = await user.read<{ category: string; month: number; factor: number }>(
      "season_rules",
    );
    const hundredths = (factor: number) => Math.round(factor * 100) / 100;
    expect(
      rules
        .map((rule) => [rule.category, rule.month, Number(rule.factor)])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ["Harinas", second, hundredths(defaultFactor("Harinas", second) - 0.1)],
      ["Infusiones", first, hundredths(defaultFactor("Infusiones", first) + 0.1)],
    ]);
  });

  test("leaving without saving changes nothing", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Yerba", quantity: 10 }]);
    await user.factor("Infusiones", 1.5);
    await open(page);
    await expect(quantity(page, "Yerba")).toHaveText("15");

    await edit(page).click();
    await button(page, "Sugerir más: Infusiones").click();
    await expect(factorRow(page, "Infusiones")).toContainText("60 % más");
    await button(page, "Volver a la lista sugerida").click();

    await expect(quantity(page, "Yerba")).toHaveText("15");
    await edit(page).click();
    await expect(factorRow(page, "Infusiones")).toContainText("50 % más");
    const rules = await user.read<{ factor: number }>("season_rules");
    expect(rules.map((rule) => Number(rule.factor))).toEqual([1.5]);
  });

  test("stops at 90 % less and 200 % more", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Yerba", quantity: 1 }]);
    await user.factor("Harinas", 0.2);
    await user.factor("Bebidas", 2.9);
    await open(page, "/suggested?view=season");

    await button(page, "Sugerir menos: Harinas").click();
    await expect(factorRow(page, "Harinas")).toContainText("90 % menos");
    await expect(button(page, "Sugerir menos: Harinas")).toBeDisabled();

    await button(page, "Sugerir más: Bebidas").click();
    await expect(factorRow(page, "Bebidas")).toContainText("200 % más");
    await expect(button(page, "Sugerir más: Bebidas")).toBeDisabled();
  });
});

test.describe("too little to predict", () => {
  test("can start from favorites instead of the last list", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await user.buy(daysAgo(3), [{ name: "Leche", quantity: 2 }]);
    const list = await user.insert("lists", { name: "Quincena" });
    await user.insert("list_items", { list_id: list, name: "Pan", quantity: 4 });
    await user.insert("list_items", { list_id: list, name: "Queso", quantity: 1 });
    const yerba = await user.insert(
      "products",
      { name: "Yerba Amanda 1 kg", category: null, barcode: null },
      "fake-service-key",
    );
    await user.insert(
      "store_products",
      { product_id: yerba, store: "dino", store_product_id: `${yerba}-dino` },
      "fake-service-key",
    );
    await user.insert("favorites", { product_id: yerba, pinned: true, hidden: false });
    await open(page);

    await expect(page.getByRole("radio", { name: /Tu última lista/ })).toBeChecked();
    await expect(page.getByText("Quincena · 2 productos")).toBeVisible();
    await expect(button(page, "Crear lista con 2 productos")).toBeVisible();

    await page.getByText("Tus favoritos").click();
    await expect(page.getByRole("radio", { name: /Tus favoritos/ })).toBeChecked();
    await button(page, "Crear lista con 1 producto").click();

    await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toContain(list);
    const created = page.url().split("/").at(-1);
    const items = await user.read<{ list_id: string; name: string; quantity: number }>(
      "list_items",
    );
    expect(
      items
        .filter((item) => item.list_id === created)
        .map((item) => [item.name, Number(item.quantity)]),
    ).toEqual([["Yerba Amanda 1 kg", 1]]);
  });

  test("says nothing is due when the pattern is known", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await user.buy(daysAgo(201), [{ name: "Sal", quantity: 1 }]);
    await user.buy(daysAgo(1), [{ name: "Sal", quantity: 1 }]);

    await page.goto("/suggested");

    await expect(
      page.getByText(`Según tus compras, en ${monthName(nextMonth())} no te toca nada.`),
    ).toBeVisible();
    await expect(page.getByText("Todavía no sabemos cada cuánto comprás.")).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /Tu última lista/ })).toBeChecked();
    await expect(page.getByRole("article")).toHaveCount(0);
  });
});

test.describe("page states and access", () => {
  test("while loading it says so, without claiming there is no data", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await monthly(user, [{ name: "Yerba", quantity: 1 }]);
    // The page waits for the profile first, so holding it holds the page.
    await user.control({ holdProfileRead: true });

    try {
      await page.goto("/suggested", { waitUntil: "commit" });
      await expect(page.getByRole("status")).toContainText("Armando tu lista sugerida…");
      await expect(button(page, "Crear lista")).toBeDisabled();
      await expect(page.getByText("Todavía no hay información suficiente")).toHaveCount(0);
    } finally {
      await user.control({ holdProfileRead: false });
    }

    await expect(card(page, "Yerba")).toBeVisible();
  });

  test("without a session it asks to sign in, and remembers where you were going", async ({
    page,
  }) => {
    await page.goto("/suggested");

    await expect(page).toHaveURL(/\/login\?next=%2Fsuggested$/);
    await expect(button(page, "Continuar con Google")).toBeVisible();
  });

  // The stand-in does not reproduce row-level security: this checks that the
  // page reads as the signed-in user. `supabase/tests/rls_lists.sql` checks the rest.
  test("one account's purchases stay out of another's suggestions", async ({
    page,
    request,
    baseURL,
  }) => {
    const ana = await signIn(page, request, baseURL!);
    await monthly(ana, [{ name: "Yerba de Ana", quantity: 1 }]);
    await page.goto("/suggested");
    await expect(card(page, "Yerba de Ana")).toBeVisible();

    await signIn(page, request, baseURL!);
    await page.goto("/suggested");

    await expect(
      page.getByRole("heading", {
        name: "Todavía no hay información suficiente para sugerirte una lista.",
      }),
    ).toBeVisible();
    await expect(page.getByText("Yerba de Ana")).toHaveCount(0);
  });

  test("my lists links to it only once something was bought", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await user.insert("lists", { name: "Quincena" });
    const link = page.getByRole("link", { name: /Lista sugerida/ });

    await page.goto("/lists");
    await expect(page.getByText("Quincena")).toBeVisible();
    await expect(link).toHaveCount(0);

    await user.buy(daysAgo(1), [{ name: "Yerba", quantity: 1 }]);
    await page.reload();
    await expect(link).toHaveAttribute("href", "/suggested");
  });
});
