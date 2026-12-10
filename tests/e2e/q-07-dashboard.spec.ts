import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-07 — the dashboard (DEV-12), beyond what `dashboard.spec.ts` covers. Every
 * expected figure is worked out by hand in a comment next to it.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

type Store = "dino" | "carrefour";
type Kind = "purchased" | "selected" | "added";
type Line = {
  product_id?: string;
  name: string;
  category?: string;
  quantity: number;
  unit_price: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

/** `YYYY-MM-DD` in Córdoba, whose calendar the dashboard follows. */
const cordobaDay = (instant: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Cordoba" }).format(instant);

const thisMonth = () => cordobaDay(new Date()).slice(0, 7);

function previousMonth() {
  const [year, month] = thisMonth().split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

/** A moment on this day of last month. */
const lastMonthOn = (day: number) => `${previousMonth()}-${String(day).padStart(2, "0")}T12:00:00Z`;

/** "Noviembre" for `2026-11`. */
function monthTitle(key: string) {
  const name = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" }).format(
    new Date(`${key}-15T12:00:00Z`),
  );
  return name.charAt(0).toUpperCase() + name.slice(1);
}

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

  const post = async (path: string, data: object, token = access_token) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${path}`, {
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const insert = async (table: string, data: object, token?: string) =>
    ((await post(table, data, token)) as { id: string }[])[0].id;

  return {
    id,
    insert,
    async buy(store: Store, lines: Line[], date = cordobaDay(new Date())) {
      await post("rpc/create_purchase", {
        p_name: "Compras",
        p_purchased_at: date,
        p_store: store,
        p_source_list_id: null,
        p_import_key: null,
        p_lines: lines,
      });
    },
    async note(productId: string, kind: Kind, times = 1, occurred_at = new Date().toISOString()) {
      for (let n = 0; n < times; n++) {
        await insert("product_events", { product_id: productId, kind, occurred_at });
      }
    },
  };
}

type User = Awaited<ReturnType<typeof signIn>>;

type Snapshot = {
  store: Store;
  price: number;
  at?: string;
  soldByWeight?: boolean;
  inStock?: boolean;
};

/** A product in the shared catalog with the prices each store showed. */
async function product(
  user: User,
  name: string,
  snapshots: Snapshot[],
  details: { brand?: string; category?: string; grams?: number } = {},
) {
  const catalog = (table: string, data: object) => user.insert(table, data, "fake-service-key");
  const productId = await catalog("products", {
    name,
    brand: details.brand ?? null,
    category: details.category ?? null,
    barcode: null,
    content_amount: details.grams ?? null,
    content_unit: details.grams ? "g" : null,
  });
  const links = new Map<Store, string>();
  for (const { store, price, at, soldByWeight, inStock } of snapshots) {
    let link = links.get(store);
    if (!link) {
      link = await catalog("store_products", {
        product_id: productId,
        store,
        store_product_id: `${productId}-${store}`,
      });
      links.set(store, link);
    }
    await catalog("price_snapshots", {
      store_product_id: link,
      price,
      region_postal_code: "5000",
      fetched_at: at ?? new Date().toISOString(),
      sold_by_weight: soldByWeight ?? false,
      in_stock: inStock ?? true,
    });
  }
  return productId;
}

/** A product with one Dino price last month and one now. */
const tracked = (user: User, name: string, before: number, now: number) =>
  product(user, name, [
    { store: "dino", price: before, at: lastMonthOn(15) },
    { store: "dino", price: now },
  ]);

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const prices = (page: Page) => region(page, "Cómo cambiaron tus precios");
const spending = (page: Page) => region(page, "En qué gastás más");
const tips = (page: Page) => region(page, "Para gastar menos la próxima");
const card = (page: Page, name: string) =>
  spending(page).getByRole("article", { name, exact: true });
const row = (page: Page, name: string) => prices(page).getByRole("row", { name });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

test.describe("price changes of the top five", () => {
  test("ranks by 3 points per purchase, 2 per choice and 1 per addition", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const add = (name: string) => tracked(user, name, 1000, 1100);
    const [six, five, four, three, two, one, old] = [
      await add("Seis puntos"),
      await add("Cinco puntos"),
      await add("Cuatro puntos"),
      await add("Tres puntos"),
      await add("Dos puntos"),
      await add("Un punto"),
      await add("Hace cien días"),
    ];
    await user.note(six, "purchased", 2);
    await user.note(five, "purchased");
    await user.note(five, "selected");
    await user.note(four, "selected", 2);
    await user.note(three, "purchased");
    await user.note(two, "selected");
    await user.note(one, "added");
    // Thirty points, all older than the 90 days that count.
    await user.note(old, "purchased", 10, daysAgo(100));

    await page.goto("/dashboard");

    await expect(prices(page).getByRole("rowheader")).toHaveText([
      "Seis puntos",
      "Cinco puntos",
      "Cuatro puntos",
      "Tres puntos",
      "Dos puntos",
    ]);
  });

  test("says whether each price rose, fell or stayed", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await user.note(await tracked(user, "Bajó diez", 1000, 900), "purchased");
    await user.note(await tracked(user, "Igual", 2000, 2000), "purchased");
    await user.note(await tracked(user, "Apenas más", 10000, 10040), "purchased");
    await user.note(await tracked(user, "Subió un cuarto", 800, 1000), "purchased");

    await page.goto("/dashboard");

    // (1000 − 900) / 1000.
    await expect(row(page, "Bajó diez")).toContainText("Bajó 10 %");
    await expect(row(page, "Igual")).toContainText("Sin cambios");
    // 40 / 10000 is 0.4 %.
    await expect(row(page, "Apenas más")).toContainText("Subió menos de 1 %");
    // (1000 − 800) / 800.
    await expect(row(page, "Subió un cuarto")).toContainText("Subió 25 %");
  });

  test("compares against the last price of last month, on Córdoba's calendar", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await product(user, "Yerba de fin de mes", [
      { store: "dino", price: 1000, at: lastMonthOn(5) },
      { store: "dino", price: 1500, at: lastMonthOn(20) },
      { store: "dino", price: 3000 },
    ]);
    // 01:00 UTC on the 1st is still 22:00 of the month before in Córdoba. The
    // other postal code keeps it apart from today's price when today is the 1st.
    const link = await user.insert(
      "store_products",
      { product_id: yerba, store: "carrefour", store_product_id: `${yerba}-carrefour` },
      "fake-service-key",
    );
    for (const [price, fetched_at, region_postal_code] of [
      [2000, `${thisMonth()}-01T01:00:00Z`, "5001"],
      [2500, new Date().toISOString(), "5000"],
    ] as const) {
      await user.insert(
        "price_snapshots",
        { store_product_id: link, price, fetched_at, region_postal_code },
        "fake-service-key",
      );
    }
    await user.note(yerba, "purchased");
    await user.buy("carrefour", [
      { product_id: yerba, name: "yerba", quantity: 1, unit_price: 2500 },
    ]);

    await page.goto("/dashboard");

    await expect(prices(page).getByRole("columnheader")).toHaveText([
      "Producto",
      "Súper",
      monthTitle(previousMonth()),
      monthTitle(thisMonth()),
      "Cambio",
    ]);
    // Bought at Carrefour: (2500 − 2000) / 2000.
    await expect(row(page, "Yerba de fin de mes").getByRole("cell")).toHaveText([
      "Carrefour",
      "$ 2.000,00",
      "$ 2.500,00",
      "Subió 25 %",
    ]);
  });

  test("leaves out a top product with no price last month, without promoting the sixth", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await user.note(await product(user, "Nuevo", [{ store: "dino", price: 500 }]), "purchased", 7);
    for (const [name, times] of [
      ["Segundo", 6],
      ["Tercero", 5],
      ["Cuarto", 4],
      ["Quinto", 3],
      ["Sexto", 2],
    ] as const) {
      await user.note(await tracked(user, name, 1000, 1100), "purchased", times);
    }

    await page.goto("/dashboard");

    await expect(prices(page).getByRole("rowheader")).toHaveText([
      "Segundo",
      "Tercero",
      "Cuarto",
      "Quinto",
    ]);
  });

  test("shows the same figures as cards on a phone", async ({ page, request, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const user = await signIn(page, request, baseURL!);
    await user.note(await tracked(user, "Yerba 1 kg", 3700, 4000), "purchased");

    await page.goto("/dashboard");

    const item = prices(page).getByRole("listitem");
    await expect(item).toContainText("Yerba 1 kg");
    await expect(item).toContainText("$ 4.000,00");
    await expect(item).toContainText("Subió 8 %");
    await expect(item).toContainText("Antes $ 3.700,00 · Dino");
    await expect(prices(page).getByRole("table")).toBeHidden();
  });
});

test.describe("most expensive", () => {
  test("adds up several purchases and keeps the top three of each ranking", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await product(user, "Yerba 1 kg", [{ store: "dino", price: 4000 }], {
      grams: 1000,
    });
    await user.buy(
      "dino",
      [
        { product_id: yerba, name: "yerba", category: "Almacén", quantity: 2, unit_price: 3000 },
        { name: "Leche 1 l", category: "Lácteos", quantity: 6, unit_price: 1000 },
        { name: "Detergente", quantity: 1, unit_price: 500 },
        { name: "Asado 1 kg", category: "Carnes", quantity: 9, unit_price: null },
      ],
      cordobaDay(new Date(Date.now() - 40 * DAY_MS)),
    );
    await user.buy("dino", [
      { product_id: yerba, name: "yerba", category: "Almacén", quantity: 1, unit_price: 4000 },
      { name: "Queso 500 g", category: "Lácteos", quantity: 1, unit_price: 5000 },
      { name: "Fideos 500 g", category: "Almacén", quantity: 1, unit_price: 800 },
    ]);

    await page.goto("/dashboard");

    // Yerba 2×3000 + 4000; leche 6×1000; queso 5000. The unpriced line is out.
    await expect(card(page, "Productos").getByRole("listitem")).toHaveText([
      /Yerba 1 kg.*\$ 10\.000,00/,
      /Leche 1 l.*\$ 6\.000,00/,
      /Queso 500 g.*\$ 5\.000,00/,
    ]);
    // Lácteos 6000 + 5000; almacén 10000 + 800; no category 500.
    await expect(card(page, "Categorías").getByRole("listitem")).toHaveText([
      /Lácteos.*\$ 11\.000,00/,
      /Almacén.*\$ 10\.800,00/,
      /Sin categoría.*\$ 500,00/,
    ]);
    // Queso 5000 for half a kilo; yerba at the last price paid; fideos 800 for
    // half a kilo. Milk is sold by the litre, so it has no price per kilo.
    await expect(card(page, "Precio más alto por kilo").getByRole("listitem")).toHaveText([
      /Queso 500 g.*\$ 10\.000,00 por kilo/,
      /Yerba 1 kg.*\$ 4\.000,00 por kilo/,
      /Fideos 500 g.*\$ 1\.600,00 por kilo/,
    ]);
  });

  test("says so when nothing bought has a weight", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await user.buy("dino", [{ name: "Leche 1 l", quantity: 1, unit_price: 1000 }]);

    await page.goto("/dashboard");

    await expect(card(page, "Precio más alto por kilo")).toContainText(
      "Ninguna de tus compras dice cuánto pesa.",
    );
  });

  test("a purchase with no prices leaves every block waiting", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await user.buy("dino", [{ name: "Yerba 1 kg", quantity: 2, unit_price: null }]);

    await page.goto("/dashboard");

    await expect(heading(page, "Falta un mes de precios")).toBeVisible();
    await expect(heading(page, "Todavía no hay compras")).toBeVisible();
    await expect(heading(page, "Todavía no hay consejos de ahorro")).toBeVisible();
  });
});

test.describe("cheaper next time", () => {
  test("works out the saving from splitting the last purchase", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const both = (name: string, dino: number, carrefour: number) =>
      product(user, name, [
        { store: "dino", price: dino },
        { store: "carrefour", price: carrefour },
      ]);
    const aceite = await both("Aceite", 1000, 1300);
    const arroz = await both("Arroz", 900, 700);
    const soloDino = await product(user, "Solo en Dino", [{ store: "dino", price: 9999 }]);
    await user.buy("carrefour", [
      { product_id: aceite, name: "aceite", quantity: 2, unit_price: 1300 },
      { product_id: arroz, name: "arroz", quantity: 4, unit_price: 700 },
      { product_id: soloDino, name: "otro", quantity: 1, unit_price: 9999 },
    ]);

    await page.goto("/dashboard");

    // All at Dino 2000 + 3600 = 5600; all at Carrefour 2600 + 2800 = 5400;
    // each where it is cheaper 2000 + 2800 = 4800. 5400 − 4800 = 600.
    const split = tips(page).getByRole("listitem").filter({ hasText: "Comprar en los dos" });
    await expect(split).toContainText("Ahorrás $ 600,00");
    // Bought at Carrefour, Dino has the oil 1300 − 1000 cheaper.
    const store = tips(page).getByRole("listitem").filter({ hasText: "Otro súper" });
    await expect(store).toContainText("Aceite");
    await expect(store).toContainText("Ahorrás $ 300,00");
    await expect(tips(page).getByRole("listitem")).toHaveCount(2);
  });

  test("suggests the larger size when it costs less per kilo", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    // The catalog is shared between tests, so the category is this user's alone.
    const category = `Cafés ${user.id.slice(0, 8)}`;
    const small = await product(user, "Café 500 g", [{ store: "dino", price: 3000 }], {
      brand: "Cabrales",
      category,
      grams: 500,
    });
    await product(user, "Café 1 kg", [{ store: "dino", price: 5000 }], {
      brand: "Cabrales",
      category,
      grams: 1000,
    });
    await user.buy("dino", [{ product_id: small, name: "café", quantity: 1, unit_price: 3000 }]);

    await page.goto("/dashboard");

    // 3000 for half a kilo is 6000 per kilo, against 5000.
    const tip = tips(page).getByRole("listitem");
    await expect(tip).toHaveCount(1);
    await expect(tip).toContainText("Tamaño más grande");
    await expect(tip).toContainText("Café 1 kg");
    await expect(tip).toContainText("$ 5.000,00 por kilo, contra $ 6.000,00");
    await expect(tip).toContainText("Ahorrás $ 1.000,00 por kilo");
  });

  test("never suggests an old price or a product out of stock", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const old = await product(user, "Precio viejo", [
      { store: "carrefour", price: 4000 },
      { store: "dino", price: 1000, at: daysAgo(45) },
    ]);
    const gone = await product(user, "Sin stock", [
      { store: "carrefour", price: 4000 },
      { store: "dino", price: 1000, inStock: false },
    ]);
    await user.buy("carrefour", [
      { product_id: old, name: "uno", quantity: 1, unit_price: 4000 },
      { product_id: gone, name: "dos", quantity: 1, unit_price: 4000 },
    ]);

    await page.goto("/dashboard");

    await expect(heading(page, "Venís comprando bien")).toBeVisible();
    await expect(tips(page).getByRole("listitem")).toHaveCount(0);
  });

  // DED-55: splitting the shop compares the two prices as if they were alike.
  // Turn on when the bug is fixed.
  test.fixme("does not count a saving between a price per kilo and a price per pack", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    // $ 2.000 per kilo at Dino, $ 900 for a pack at Carrefour.
    const queso = await product(user, "Queso", [
      { store: "dino", price: 2000, soldByWeight: true },
      { store: "carrefour", price: 900 },
    ]);
    const arroz = await product(user, "Arroz", [
      { store: "dino", price: 1000 },
      { store: "carrefour", price: 1500 },
    ]);
    await user.buy("dino", [
      { product_id: queso, name: "queso", quantity: 1, unit_price: 2000 },
      { product_id: arroz, name: "arroz", quantity: 1, unit_price: 1000 },
    ]);

    await page.goto("/dashboard");

    // Only the rice can be compared: one product cannot be split, and it was
    // already bought where it is cheaper.
    await expect(heading(page, "Venís comprando bien")).toBeVisible();
    await expect(tips(page).getByText("Comprar en los dos")).toHaveCount(0);
  });
});

test.describe("journey, page states and access", () => {
  test("a list marked as purchased shows up in the statistics", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const list = await user.insert("lists", { name: "Quincena" });
    await user.insert("list_items", {
      list_id: list,
      name: "Yerba 1 kg",
      quantity: 2,
      unit_price: 4000,
    });
    await user.insert("list_items", {
      list_id: list,
      name: "Arroz 1 kg",
      quantity: 1,
      unit_price: 2500,
    });

    await page.goto(`/lists/${list}`);
    await hydrated(page);
    await page.getByRole("button", { name: "Marcar como comprada", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, marcar como comprada" }).click();
    await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();

    await page.goto("/lists");
    await page.getByRole("link", { name: "Estadísticas" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    // 2 × 4000, then 1 × 2500.
    await expect(card(page, "Productos").getByRole("listitem")).toHaveText([
      /Yerba 1 kg.*\$ 8\.000,00/,
      /Arroz 1 kg.*\$ 2\.500,00/,
    ]);
  });

  test("while loading it says so, without claiming there is no data", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await user.buy("dino", [{ name: "Yerba 1 kg", quantity: 1, unit_price: 4000 }]);
    const hold = (holdProfileRead: boolean) =>
      request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, { data: { holdProfileRead } });
    // The page waits for the profile first, so holding it holds the page.
    await hold(true);

    try {
      await page.goto("/dashboard", { waitUntil: "commit" });
      await expect(page.getByRole("status")).toContainText("Calculando tus estadísticas…");
      await expect(heading(page, "Todavía no hay compras")).toHaveCount(0);
      await expect(page.getByRole("article")).toHaveCount(0);
    } finally {
      await hold(false);
    }

    await expect(card(page, "Productos")).toContainText("$ 4.000,00");
  });

  // DED-53: now and then the retry never finishes and the button stays disabled.
  // Turn on when the bug is fixed.
  test.fixme("a failed load can be retried", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    const fail = (listsRead: boolean) =>
      request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, {
        data: { fail: { listsRead } },
      });
    await fail(true);
    await page.goto("/dashboard");
    await expect(page.getByText("No pudimos cargar tus estadísticas")).toBeVisible();
    await hydrated(page);

    await fail(false);
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();

    await expect(heading(page, "Todavía no hay compras")).toBeVisible();
  });

  test("without a session it asks to sign in, and remembers where you were going", async ({
    page,
  }) => {
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
  });

  // The stand-in does not reproduce row-level security: this checks that the
  // page reads as the signed-in user. `supabase/tests/rls_lists.sql` checks the rest.
  test("one account's purchases stay out of another's statistics", async ({
    page,
    request,
    baseURL,
  }) => {
    const ana = await signIn(page, request, baseURL!);
    await ana.note(await tracked(ana, "Yerba de Ana", 1000, 1100), "purchased");
    await ana.buy("dino", [{ name: "Compra de Ana", quantity: 1, unit_price: 4000 }]);
    await page.goto("/dashboard");
    await expect(card(page, "Productos")).toContainText("Compra de Ana");
    await expect(row(page, "Yerba de Ana")).toBeVisible();

    await signIn(page, request, baseURL!);
    await page.goto("/dashboard");

    await expect(heading(page, "Falta un mes de precios")).toBeVisible();
    await expect(heading(page, "Todavía no hay compras")).toBeVisible();
    await expect(page.getByText("Compra de Ana")).toHaveCount(0);
    await expect(page.getByText("Yerba de Ana")).toHaveCount(0);
  });
});
