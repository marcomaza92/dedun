import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/** DEV-11 — favorites, against the local stand-in for Supabase. */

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
  /** Waits until the database holds this decision: the screen shows it first. */
  const saved = (flags: { pinned: boolean; hidden: boolean }) =>
    expect
      .poll(async () => {
        const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/favorites`, {
          headers: { authorization: `Bearer ${access_token}` },
        });
        return (await response.json()) as object[];
      })
      .toEqual([expect.objectContaining(flags)]);
  return { id, insert, saved };
}

type User = Awaited<ReturnType<typeof signIn>>;

/** A product in the shared catalog with a price, chosen in `lists` of the user's lists. */
async function chosen(user: User, name: string, price: number, lists: number) {
  const catalog = (table: string, data: object) => user.insert(table, data, "fake-service-key");
  const productId = await catalog("products", {
    name,
    barcode: null,
    content_amount: 1000,
    content_unit: "g",
  });
  const storeProduct = await catalog("store_products", {
    product_id: productId,
    store: "dino",
    store_product_id: productId,
  });
  await catalog("price_snapshots", {
    store_product_id: storeProduct,
    price,
    region_postal_code: "5000",
    fetched_at: new Date().toISOString(),
  });
  for (let n = 0; n < lists; n++) {
    const list = await user.insert("lists", { name: `Compras ${n + 1}` });
    const item = await user.insert("list_items", { list_id: list, name });
    await user.insert("item_matches", {
      item_id: item,
      store: "dino",
      product_id: productId,
      chosen_by: "user",
    });
  }
  return productId;
}

const card = (page: Page, name: string) => page.getByRole("article", { name });
const frequent = (page: Page) => page.getByRole("region", { name: "Los que elegís seguido" });
const pinned = (page: Page) => page.getByRole("region", { name: "Fijados" });

test("with nothing chosen twice, says so and leads to the lists", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  await chosen(user, "Arroz Gallo 1 kg", 2980, 1);

  await page.goto("/favorites");
  await expect(page.getByRole("heading", { name: "Todavía no hay favoritos" })).toBeVisible();
  await page.getByRole("link", { name: "Ir a mis listas" }).click();
  await expect(page).toHaveURL(/\/lists$/);
  await page.getByRole("link", { name: "Favoritos" }).click();
  await expect(page).toHaveURL(/\/favorites$/);
});

test("lists a product chosen in two lists, and keeps a pin", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await chosen(user, "Yerba Amanda 1 kg", 4000, 2);
  await chosen(user, "Arroz Gallo 1 kg", 2980, 1);

  await page.goto("/favorites");
  const yerba = frequent(page).getByRole("article", { name: "Yerba Amanda 1 kg" });
  await expect(yerba).toContainText("$ 4.000,00 por kilo");
  await expect(yerba).toContainText("Dino");
  await expect(yerba).toContainText("Elegido en 2 listas");
  await expect(card(page, "Arroz Gallo 1 kg")).toHaveCount(0);

  await yerba.getByRole("button", { name: "Fijar" }).click();
  await expect(pinned(page).getByRole("article", { name: "Yerba Amanda 1 kg" })).toBeVisible();
  await user.saved({ pinned: true, hidden: false });
  await page.reload();
  await pinned(page).getByRole("button", { name: "Fijado" }).click();
  await expect(frequent(page).getByRole("article", { name: "Yerba Amanda 1 kg" })).toBeVisible();
});

test("hides a product, undoes it, and shows it again later", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await chosen(user, "Yerba Amanda 1 kg", 4000, 2);
  await chosen(user, "Leche Entera 1 l", 1650, 3);

  await page.goto("/favorites");
  await card(page, "Leche Entera 1 l").getByRole("button", { name: "Ocultar" }).click();
  await expect(card(page, "Leche Entera 1 l")).toHaveCount(0);
  await expect(page.getByText("Ocultaste Leche Entera 1 l.")).toBeVisible();
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(card(page, "Leche Entera 1 l")).toBeVisible();
  // Otherwise the first "hide" satisfies the wait below, and the reload can
  // overtake the undo and the second "hide".
  await user.saved({ pinned: false, hidden: false });

  await card(page, "Leche Entera 1 l").getByRole("button", { name: "Ocultar" }).click();
  await user.saved({ pinned: false, hidden: true });
  await page.reload();
  await page.getByRole("button", { name: "Ver productos ocultos (1)" }).click();
  await expect(page.getByRole("heading", { name: "Ocultos" })).toBeVisible();
  await card(page, "Leche Entera 1 l").getByRole("button", { name: "Volver a mostrar" }).click();
  await expect(page.getByText("No tenés productos ocultos.")).toBeVisible();
  await page.goBack();
  await expect(card(page, "Leche Entera 1 l")).toBeVisible();
});

test("with everything hidden, the hidden products can still be reached", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  await chosen(user, "Yerba Amanda 1 kg", 4000, 2);

  await page.goto("/favorites");
  await card(page, "Yerba Amanda 1 kg").getByRole("button", { name: "Ocultar" }).click();
  await expect(page.getByRole("heading", { name: "Todavía no hay favoritos" })).toBeVisible();
  await page.getByRole("button", { name: "Ver productos ocultos (1)" }).click();
  await expect(card(page, "Yerba Amanda 1 kg")).toBeVisible();
});

test("a change that cannot be saved is undone and reported", async ({
  page,
  request,
  baseURL,
}) => {
  const user = await signIn(page, request, baseURL!);
  await chosen(user, "Yerba Amanda 1 kg", 4000, 2);
  await page.goto("/favorites");
  await expect(card(page, "Yerba Amanda 1 kg")).toBeVisible();

  await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, {
    data: { fail: { listsWrite: true } },
  });
  await card(page, "Yerba Amanda 1 kg").getByRole("button", { name: "Fijar" }).click();
  await expect(page.getByText("No pudimos guardar el cambio")).toBeVisible();
  await expect(frequent(page).getByRole("button", { name: "Fijar" })).toBeVisible();
});

test("a failed load is not shown as an empty page", async ({ page, request, baseURL }) => {
  const user = await signIn(page, request, baseURL!);
  await request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, {
    data: { fail: { listsRead: true } },
  });

  await page.goto("/favorites");
  await expect(page.getByText("No pudimos cargar tus favoritos")).toBeVisible();
  await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeVisible();
  await expect(page.getByText("Todavía no hay favoritos")).toHaveCount(0);
});
