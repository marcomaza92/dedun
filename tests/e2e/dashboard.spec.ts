import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/** DEV-12 — the dashboard, against the local stand-in for Supabase. */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);

  const insert = async (table: string, data: object, token = access_token) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, {
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    return ((await response.json()) as { id: string }[])[0].id;
  };
  const buy = async (store: string, lines: object[]) => {
    await request.post(`${FAKE_SUPABASE_URL}/rest/v1/rpc/create_purchase`, {
      headers: { authorization: `Bearer ${access_token}` },
      data: {
        p_name: "Compras",
        p_purchased_at: new Date().toISOString().slice(0, 10),
        p_store: store,
        p_source_list_id: null,
        p_import_key: null,
        p_lines: lines,
      },
    });
  };
  return { id, insert, buy };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** The 15th of last month: always inside it, whatever today is. */
function lastMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12)).toISOString();
}

type Seed = {
  name: string;
  brand: string;
  category: string;
  grams: number;
  prices: { store: "dino" | "carrefour"; now: number; before?: number }[];
};

/** A product in the shared catalog with this month's and maybe last month's prices. */
async function catalogProduct(user: User, { name, brand, category, grams, prices }: Seed) {
  const catalog = (table: string, data: object) => user.insert(table, data, "fake-service-key");
  const productId = await catalog("products", {
    name,
    brand,
    category,
    barcode: null,
    content_amount: grams,
    content_unit: "g",
  });
  for (const { store, now, before } of prices) {
    const storeProduct = await catalog("store_products", {
      product_id: productId,
      store,
      store_product_id: `${productId}-${store}`,
    });
    const snapshot = (price: number, fetched_at: string) =>
      catalog("price_snapshots", {
        store_product_id: storeProduct,
        price,
        region_postal_code: "5000",
        fetched_at,
      });
    await snapshot(now, new Date().toISOString());
    if (before) await snapshot(before, lastMonth());
  }
  return productId;
}

const block = (page: Page, name: string) => page.getByRole("region", { name });
const prices = (page: Page) => block(page, "Cómo cambiaron tus precios");
const spending = (page: Page) => block(page, "En qué gastás más");
const tips = (page: Page) => block(page, "Para gastar menos la próxima");

test("with nothing bought, every block says what it is waiting for", async ({
  page,
  request,
  baseURL,
}) => {
  await signIn(page, request, baseURL!);

  await page.goto("/dashboard");
  await expect(prices(page)).toContainText("Falta un mes de precios");
  await expect(spending(page)).toContainText("Todavía no hay compras");
  await expect(tips(page)).toContainText("Todavía no hay consejos de ahorro");
  await page.getByRole("link", { name: "Ir a mis listas" }).click();
  await expect(page).toHaveURL(/\/lists$/);
  await page.getByRole("link", { name: "Estadísticas" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("shows price changes, spending and savings worked out from purchases", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  // The catalog is shared between tests, so the category is this user's alone.
  const category = `Yerbas ${user.id.slice(0, 8)}`;
  const amanda = await catalogProduct(user, {
    name: "Yerba Amanda 1 kg",
    brand: "Amanda",
    category,
    grams: 1000,
    prices: [
      { store: "carrefour", now: 4000, before: 3700 },
      { store: "dino", now: 3680 },
    ],
  });
  await catalogProduct(user, {
    name: "Yerba Playadito 1 kg",
    brand: "Playadito",
    category,
    grams: 1000,
    prices: [{ store: "dino", now: 3500 }],
  });
  await user.insert("product_events", {
    product_id: amanda,
    kind: "purchased",
    occurred_at: new Date().toISOString(),
  });
  await user.buy("carrefour", [
    { product_id: amanda, name: "yerba", category: "Almacén", quantity: 4, unit_price: 4000 },
  ]);

  await page.goto("/dashboard");
  // 3700 → 4000 is 8.1 % more.
  const row = prices(page).getByRole("row", { name: /Yerba Amanda 1 kg/ });
  await expect(row).toContainText("Carrefour");
  await expect(row).toContainText("$ 3.700,00");
  await expect(row).toContainText("$ 4.000,00");
  await expect(row).toContainText("Subió 8 %");

  // 4 × 4000.
  await expect(spending(page).getByRole("article", { name: "Productos" })).toContainText(
    "$ 16.000,00",
  );
  await expect(spending(page).getByRole("article", { name: "Categorías" })).toContainText("Almacén");
  await expect(
    spending(page).getByRole("article", { name: "Precio más alto por kilo" }),
  ).toContainText("$ 4.000,00 por kilo");

  // Dino has it 4000 − 3680 cheaper; Playadito costs 4000 − 3500 less per kilo.
  await expect(tips(page)).toContainText("En Dino sale $ 3.680,00. En Carrefour, $ 4.000,00.");
  await expect(tips(page)).toContainText("Ahorrás $ 320,00");
  await expect(tips(page)).toContainText(`${category}: probá Yerba Playadito 1 kg`);
  await expect(tips(page)).toContainText("Ahorrás $ 500,00 por kilo");
});

test("a block with data sits next to blocks still waiting", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await user.buy("dino", [
    { product_id: null, name: "Arroz 1 kg", category: null, quantity: 2, unit_price: 2590 },
  ]);

  await page.goto("/dashboard");
  await expect(prices(page)).toContainText("Falta un mes de precios");
  await expect(spending(page)).toContainText("$ 5.180,00");
  await expect(tips(page)).toContainText("Venís comprando bien");
});

test("a failed load is not shown as an empty page", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, {
    data: { fail: { listsRead: true } },
  });

  await page.goto("/dashboard");
  await expect(page.getByText("No pudimos cargar tus estadísticas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeVisible();
  await expect(page.getByText("Todavía no hay compras")).toHaveCount(0);
});
