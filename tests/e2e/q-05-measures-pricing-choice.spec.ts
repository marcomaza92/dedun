import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-05 — measures, pricing and product choice (DEV-06 to DEV-10), beyond what
 * `product-choice.spec.ts` covers. That spec puts search results straight into
 * the browser; here the app searches for them, through the real adapters, in the
 * stand-in stores. Real prices are checked by `pnpm test:live`.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

type Store = "dino" | "carrefour";

/** The built-in "Maple" (30 units) in the stand-in. */
const MAPLE = "00000000-0000-4000-8000-000000000002";

async function newUser(request: APIRequestContext) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  const headers = { authorization: `Bearer ${access_token}` };
  const rest = (path: string) => `${FAKE_SUPABASE_URL}/rest/v1/${path}`;

  return {
    cookieValue,
    async insert(table: string, data: object): Promise<{ id: string }> {
      const response = await request.post(rest(table), { headers, data });
      expect(response.ok()).toBe(true);
      return ((await response.json()) as { id: string }[])[0];
    },
    async read<T>(table: string, query = "select=*"): Promise<T[]> {
      const response = await request.get(rest(`${table}?${query}`), { headers });
      expect(response.ok()).toBe(true);
      return (await response.json()) as T[];
    },
    async update(table: string, id: string, data: object) {
      const response = await request.patch(rest(`${table}?id=eq.${id}`), { headers, data });
      expect(response.ok()).toBe(true);
    },
  };
}

type User = Awaited<ReturnType<typeof newUser>>;

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const user = await newUser(request);
  await page.context().clearCookies();
  await page.context().addCookies([{ name: "sb-127-auth-token", value: user.cookieValue, url: baseURL }]);
  return user;
}

type Item = { name: string; quantity?: number; unit_price?: number; measure_id?: string };

async function makeList(user: User, items: Item[]) {
  const list = await user.insert("lists", { name: "Compras" });
  const ids: string[] = [];
  for (const item of items) {
    ids.push((await user.insert("list_items", { list_id: list.id, ...item })).id);
  }
  return { id: list.id, itemIds: ids };
}

/** A made-up word, so a test only ever finds the products it put on the shelves. */
const newWord = () =>
  `zq${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;

const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

async function stock(
  request: APIRequestContext,
  products: { store: Store; name: string; price: number; barcode?: string }[],
) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: products.map((p) => ({ ...p, storeProductId: `${p.store}-${p.barcode ?? p.name}` })),
  });
  expect(response.ok()).toBe(true);
}

/** The same product in both stores. */
function inBoth(name: string, dino: number, carrefour: number) {
  const barcode = newBarcode();
  return [
    { store: "dino" as const, name, price: dino, barcode },
    { store: "carrefour" as const, name, price: carrefour, barcode },
  ];
}

async function outage(request: APIRequestContext, store: Store, word: string, down: boolean) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/outages`, {
    data: { store, word, down },
  });
  expect(response.ok()).toBe(true);
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const options = (page: Page, column: "Populares" | "Más baratos") =>
  region(page, column).getByRole("button");
const summary = (page: Page) => page.getByRole("complementary", { name: "Resumen" });

async function pick(page: Page, product: string) {
  await options(page, "Más baratos").filter({ hasText: product }).click();
  await summary(page).getByRole("button", { name: "Usar este producto" }).click();
}

test.describe("measures", () => {
  test("the list shows a price per kilo, litre or unit only when the name says the size", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [
      { name: "Yerba 500 g", unit_price: 3000 },
      { name: "Leche 1,5 L", unit_price: 3000 },
      { name: "Jabón x3 90 g", unit_price: 2700 },
      { name: "Huevos maple", unit_price: 9000 },
      { name: "Pan casero", unit_price: 900 },
    ]);
    await page.goto(`/lists/${id}`);

    await expect(row(page, "Yerba 500 g")).toContainText("$ 6.000,00 por kilo");
    await expect(row(page, "Leche 1,5 L")).toContainText("$ 2.000,00 por litro");
    // Three soaps of 90 g are 270 g.
    await expect(row(page, "Jabón x3 90 g")).toContainText("$ 10.000,00 por kilo");
    await expect(row(page, "Huevos maple")).toContainText("$ 300,00 por unidad");
    await expect(row(page, "Pan casero")).toContainText("$ 900,00 c/u");
  });

  test("a Maple asks for 30 eggs: other sizes are flagged and never converted", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, [
      { store: "dino", name: `Huevos ${word} x 30 u`, price: 9000 },
      { store: "carrefour", name: `Huevos ${word} x 12 u`, price: 3000 },
      { store: "carrefour", name: `Huevos ${word} x 6 u`, price: 2400 },
    ]);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Huevos ${word}`, measure_id: MAPLE }]);
    await page.goto(`/lists/${id}/choose`);

    await expect(page.getByText("En tu lista: 1 maple")).toBeVisible();
    const cheapest = options(page, "Más baratos");
    await expect(cheapest).toHaveCount(3);
    await expect(cheapest.nth(0)).toContainText("Otro tamaño: 12 u.");
    await expect(cheapest.nth(1)).toContainText("x 30 u");
    await expect(cheapest.nth(1)).not.toContainText("Otro tamaño");
    await expect(cheapest.nth(2)).toContainText("Otro tamaño: 6 u.");

    await pick(page, "x 12 u");

    // One box of 12 costs what it costs: it is not scaled up to 30 eggs.
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 3.000,00");
  });

  test("cheapest is by price per kilo, and leaves out a size nobody can read", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, [
      { store: "dino", name: `Yerba ${word} 500 g`, price: 3000 },
      { store: "carrefour", name: `Yerba ${word} 1 kg`, price: 5000 },
      { store: "dino", name: `Yerba ${word} suave`, price: 100 },
    ]);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}/choose`);

    const cheapest = options(page, "Más baratos");
    await expect(cheapest).toHaveCount(2);
    // The dearer package is the cheaper yerba.
    await expect(cheapest.nth(0)).toContainText("1 kg");
    await expect(cheapest.nth(0)).toContainText("$ 5.000,00 por kilo");
    await expect(cheapest.nth(1)).toContainText("$ 6.000,00 por kilo");
    await expect(options(page, "Populares").filter({ hasText: "suave" })).toContainText(
      "Tamaño desconocido",
    );
  });
});

test.describe("pricing", () => {
  test("pricing a list searches both stores, leads to choosing and survives a reload", async ({
    page,
    request,
    baseURL,
  }) => {
    const yerba = newWord();
    const leche = newWord();
    await stock(request, [
      ...inBoth(`Yerba ${yerba} 1 kg`, 6990, 6150),
      ...inBoth(`Leche ${leche} 1 L`, 1500, 1600),
    ]);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${yerba}` }, { name: `Leche ${leche}` }]);
    await page.goto(`/lists/${id}`);
    await hydrated(page);

    await button(page, "Poner precio a la lista").click();
    await expect(page.getByText("2 de 2 productos con precio")).toBeVisible();

    await page.reload();
    await expect(page.getByText("2 de 2 productos con precio")).toBeVisible();
    await page.getByRole("link", { name: "Elegir productos" }).click();

    await expect(heading(page, `Yerba ${yerba}`)).toBeVisible();
    await expect(options(page, "Populares").filter({ hasText: "Dino" })).toContainText("$ 6.990,00");
    await expect(options(page, "Populares")).toHaveCount(1); // one barcode, shown once
    await expect(options(page, "Más baratos")).toContainText("Carrefour");
    await expect(options(page, "Más baratos")).toContainText("$ 6.150,00");
  });

  test("a list longer than one batch of 20 is priced completely", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(
      user,
      Array.from({ length: 45 }, (_, at) => ({ name: `Producto ${word} ${at + 1}` })),
    );
    await page.goto(`/lists/${id}`);
    await hydrated(page);

    await button(page, "Poner precio a la lista").click();

    await expect(page.getByText("45 de 45 productos con precio")).toBeVisible({ timeout: 30_000 });
  });

  test("a store that fails during pricing is reported, and resuming fills it in", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Yerba ${word} 1 kg`, 6990, 6150));
    await outage(request, "dino", word, true);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}`);
    await hydrated(page);

    await button(page, "Poner precio a la lista").click();
    await expect(page.getByText("Falta el precio de 1 producto: una tienda no respondió.")).toBeVisible();
    await expect(page.getByText("0 de 1 productos con precio")).toBeVisible();

    await outage(request, "dino", word, false);
    await button(page, "Seguir buscando precios").click();

    await expect(page.getByText("1 de 1 productos con precio")).toBeVisible();
    await expect(page.getByRole("link", { name: "Elegir productos" })).toBeVisible();
  });

  test("with one store down its options are missing, and retrying brings them", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, [
      { store: "dino", name: `Yerba ${word} uno 1 kg`, price: 6990 },
      { store: "carrefour", name: `Yerba ${word} dos 1 kg`, price: 6150 },
    ]);
    await outage(request, "dino", word, true);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}/choose`);

    const warning = page.getByText("Dino no respondió: estas opciones son de la otra tienda.");
    await expect(warning).toBeVisible();
    await expect(options(page, "Más baratos")).toHaveCount(1);

    await outage(request, "dino", word, false);
    await button(page, "Intentar de nuevo").click();

    await expect(options(page, "Más baratos")).toHaveCount(2);
    await expect(warning).toHaveCount(0);
  });

  test("with both stores down it is an error, not an empty result, until a retry works", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Yerba ${word} 1 kg`, 6990, 6150));
    await outage(request, "dino", word, true);
    await outage(request, "carrefour", word, true);
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}/choose`);

    await expect(heading(page, "No pudimos buscar en las tiendas")).toBeVisible();
    await expect(heading(page, "No encontramos opciones")).toHaveCount(0);

    await outage(request, "dino", word, false);
    await outage(request, "carrefour", word, false);
    await button(page, "Intentar de nuevo").click();

    await expect(options(page, "Más baratos")).toHaveCount(1);
  });

  test("a product added after pricing is not reported as a store failure", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Yerba ${word} 1 kg`, 6990, 6150));
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}`);
    await hydrated(page);
    await button(page, "Poner precio a la lista").click();
    await expect(page.getByText("1 de 1 productos con precio")).toBeVisible();

    await user.insert("list_items", { list_id: id, name: `Leche ${word}` });
    await page.reload();

    await expect(page.getByText("1 de 2 productos con precio")).toBeVisible();
    await expect(page.getByText("Todavía no buscamos 1 producto.")).toBeVisible();
    await expect(page.getByText("una tienda no respondió")).toHaveCount(0);

    await hydrated(page);
    await button(page, "Seguir buscando precios").click();

    await expect(page.getByText("2 de 2 productos con precio")).toBeVisible();
  });
});

test.describe("product choice", () => {
  test("searching with other words finds a product the list's name did not", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Gaseosa ${word} 2 L`, 3000, 3200));
    const user = await signIn(page, request, baseURL!);
    const typed = `Bebida ${newWord()}`;
    const { id } = await makeList(user, [{ name: typed }]);
    await page.goto(`/lists/${id}/choose`);
    await expect(heading(page, "No encontramos opciones")).toBeVisible();

    await button(page, "Buscar con otras palabras").click();
    await page.getByRole("textbox", { name: "¿Qué buscás?" }).fill(`Gaseosa ${word}`);
    await button(page, "Buscar").click();
    await expect(page.getByText(`Resultados para “Gaseosa ${word}”.`)).toBeVisible();
    await pick(page, word);

    await expect(heading(page, "Elegiste el producto")).toBeVisible();
    await expect(region(page, "Todo en Dino")).toContainText("$ 3.000,00");
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 3.200,00");
    // Remembered under what the user typed, not under what was searched.
    await expect
      .poll(async () =>
        (await user.read<{ normalized_name: string }>("aliases")).map((a) => a.normalized_name),
      )
      .toEqual([typed.toLowerCase(), typed.toLowerCase()]);
  });

  test("totals count every unit on the list", async ({ page, request, baseURL }) => {
    const word = newWord();
    await stock(request, inBoth(`Leche ${word} 1 L`, 1000, 1200));
    const user = await signIn(page, request, baseURL!);
    const { id } = await makeList(user, [{ name: `Leche ${word}`, quantity: 3 }]);
    await page.goto(`/lists/${id}/choose`);

    await pick(page, word);

    await expect(region(page, "Todo en Dino")).toContainText("$ 3.000,00");
    await expect(region(page, "Todo en Carrefour")).toContainText("$ 3.600,00");
    await expect(region(page, "Todo en Dino")).toContainText("Más barato");
    // Splitting the trip saves nothing, so it is not recommended.
    await expect(region(page, "Combinando las dos")).not.toContainText("Más barato");
    await page.getByRole("link", { name: "Volver a la lista" }).last().click();
    await expect(row(page, `Leche ${word}`)).toContainText("$ 3.000,00");
  });

  test("what was bought before comes first among the popular ones", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const usual = `Yerba ${word} de siempre 1 kg`;
    await stock(request, [
      { store: "dino", name: `Yerba ${word} nueva 1 kg`, price: 5000 },
      { store: "carrefour", name: usual, price: 6000 },
    ]);
    const user = await signIn(page, request, baseURL!);
    await user.insert("purchase_lines", { purchase_id: "earlier", name: usual });
    const { id } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}/choose`);

    const popular = options(page, "Populares");
    await expect(popular).toHaveCount(2);
    await expect(popular.nth(0)).toContainText("de siempre");
    await expect(popular.nth(0)).toContainText("La compraste 1 vez");
    await expect(popular.nth(1)).not.toContainText("La compraste");
  });

  test("a product changed on another device is not overwritten", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Yerba ${word} 1 kg`, 6990, 6150));
    const user = await signIn(page, request, baseURL!);
    const { id, itemIds } = await makeList(user, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${id}/choose`);
    await expect(options(page, "Más baratos")).toHaveCount(1);

    await user.update("list_items", itemIds[0], { quantity: 4 });
    await pick(page, word);

    await expect(page.getByText("Este producto cambió en otro dispositivo.")).toBeVisible();
    await expect(page.getByText("En tu lista: 4 unidades")).toBeVisible();
    const [item] = await user.read<{ match_status: string; unit_price: number | null }>(
      "list_items",
      `id=eq.${itemIds[0]}`,
    );
    expect(item).toMatchObject({ match_status: "needs_choice", unit_price: null });
  });

  test("one account's list and remembered products stay out of another's", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stock(request, inBoth(`Yerba ${word} 1 kg`, 6990, 6150));
    const ana = await signIn(page, request, baseURL!);
    const anas = await makeList(ana, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${anas.id}/choose`);
    await pick(page, word);
    await expect.poll(async () => (await ana.read("aliases")).length).toBe(2);

    const beto = await signIn(page, request, baseURL!);
    await page.goto(`/lists/${anas.id}/choose`);
    await expect(heading(page, "No encontramos esta lista")).toBeVisible();

    // The same name on Beto's list is still a question for Beto.
    const betos = await makeList(beto, [{ name: `Yerba ${word}` }]);
    await page.goto(`/lists/${betos.id}/choose`);
    await expect(heading(page, `Yerba ${word}`)).toBeVisible();
    await expect(button(page, "Elegí una opción")).toBeDisabled();
    expect(await beto.read("aliases")).toHaveLength(0);
  });
});
