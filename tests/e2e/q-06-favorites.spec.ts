import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-06 — favorites and product activity (DEV-11), beyond what
 * `favorites.spec.ts` covers. That spec puts matches straight into the database;
 * here the first tests get them by choosing products in the app.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function newUser(request: APIRequestContext) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  expect(created.ok()).toBe(true);
  const { id, cookieValue } = (await created.json()) as { id: string; cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  const rest = (path: string) => `${FAKE_SUPABASE_URL}/rest/v1/${path}`;

  return {
    id,
    cookieValue,
    async insert(table: string, data: object, token = access_token): Promise<string> {
      const response = await request.post(rest(table), {
        headers: { authorization: `Bearer ${token}` },
        data,
      });
      expect(response.ok()).toBe(true);
      return ((await response.json()) as { id: string }[])[0].id;
    },
    async read<T>(table: string): Promise<T[]> {
      const response = await request.get(rest(table), {
        headers: { authorization: `Bearer ${access_token}` },
      });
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

type User = Awaited<ReturnType<typeof newUser>>;

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const user = await newUser(request);
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: user.cookieValue, url: baseURL }]);
  return user;
}

/** A product in the shared catalog, with no store price yet. */
async function product(user: User, name: string) {
  return user.insert(
    "products",
    { name, barcode: null, content_amount: 1000, content_unit: "g" },
    "fake-service-key",
  );
}

async function sell(
  user: User,
  productId: string,
  store: "dino" | "carrefour",
  price: number,
) {
  const link = await user.insert(
    "store_products",
    { product_id: productId, store, store_product_id: `${store}-${productId}` },
    "fake-service-key",
  );
  await user.insert(
    "price_snapshots",
    {
      store_product_id: link,
      price,
      region_postal_code: "5000",
      fetched_at: new Date().toISOString(),
    },
    "fake-service-key",
  );
}

/** One new list that has chosen these products. Returns the list's id. */
async function listChoosing(user: User, listName: string, productIds: string[]) {
  const list = await user.insert("lists", { name: listName });
  for (const productId of productIds) {
    const item = await user.insert("list_items", { list_id: list, name: "Producto" });
    await user.insert("item_matches", {
      item_id: item,
      store: "dino",
      product_id: productId,
      chosen_by: "user",
    });
  }
  return list;
}

/** A product sold in Dino and chosen in `lists` new lists. */
async function chosen(user: User, name: string, lists: number) {
  const id = await product(user, name);
  await sell(user, id, "dino", 1000);
  for (let n = 1; n <= lists; n++) await listChoosing(user, `${name} ${n}`, [id]);
  return id;
}

/** A made-up word, so a store search only finds what this test put on the shelves. */
const newWord = () =>
  `zq${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;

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
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const card = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const pinned = (page: Page) => region(page, "Fijados");
const frequent = (page: Page) => region(page, "Los que elegís seguido");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const empty = (page: Page) => heading(page, "Todavía no hay favoritos");

/** The saved pin and hide decisions. The screen changes before they are saved. */
const marks = (user: User) => async () =>
  (await user.read<{ product_id: string; pinned: boolean; hidden: boolean }>("favorites")).map(
    ({ product_id, pinned, hidden }) => ({ product_id, pinned, hidden }),
  );

const events = (user: User) => async () =>
  (await user.read<{ kind: string }>("product_events")).map((event) => event.kind).sort();

/** Chooses the only product on offer on a list's choice screen. */
async function chooseOnScreen(page: Page, listId: string, word: string) {
  await page.goto(`/lists/${listId}/choose`);
  await region(page, "Más baratos").getByRole("button").filter({ hasText: word }).click();
  await page
    .getByRole("complementary", { name: "Resumen" })
    .getByRole("button", { name: "Usar este producto" })
    .click();
}

async function listAskingFor(user: User, name: string) {
  const list = await user.insert("lists", { name: "Compras" });
  await user.insert("list_items", { list_id: list, name });
  return list;
}

test.describe("derived from what the user does", () => {
  test("a product chosen in one list becomes a favorite when a second list takes it", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const name = `Yerba ${word} 1 kg`;
    await stockBoth(request, name, 6990, 6150);
    const user = await signIn(page, request, baseURL!);

    await chooseOnScreen(page, await listAskingFor(user, `Yerba ${word}`), word);
    // The choice is remembered in both stores, then noted once.
    await expect.poll(events(user)).toEqual(["selected"]);
    await page.goto("/favorites");
    await expect(empty(page)).toBeVisible();

    // The same words on another list: the remembered product is taken unasked.
    await page.goto(`/lists/${await listAskingFor(user, `Yerba ${word}`)}/choose`);
    await expect.poll(events(user)).toContain("added");

    await page.goto("/favorites");
    const favorite = frequent(page).getByRole("article", { name, exact: true });
    await expect(favorite).toContainText("Elegido en 2 listas");
    // The cheaper of the two stores.
    await expect(favorite).toContainText("$ 6.150,00");
    await expect(favorite).toContainText("Carrefour");
    await expect(favorite).toContainText("$ 6.150,00 por kilo");
    // One barcode is one product, not one card per store.
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  test("recording a purchase is noted, and does not by itself make a favorite", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    await stockBoth(request, `Yerba ${word} 1 kg`, 6150, 6990);
    const user = await signIn(page, request, baseURL!);
    const list = await listAskingFor(user, `Yerba ${word}`);
    await chooseOnScreen(page, list, word);
    await expect.poll(events(user)).toEqual(["selected"]);

    await page.goto(`/lists/${list}`);
    await hydrated(page);
    await button(page, "Marcar como comprada").click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, marcar como comprada" }).click();
    await expect(page.getByText("Guardamos la compra en tu historial.")).toBeVisible();
    await expect.poll(events(user)).toEqual(["purchased", "selected"]);

    // One list and one purchase of it are still one list.
    await page.goto("/favorites");
    await expect(empty(page)).toBeVisible();
  });

  test("deleting a list lowers the count, and only a pinned product stays", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await product(user, "Yerba 1 kg");
    const arroz = await product(user, "Arroz 1 kg");
    await sell(user, yerba, "dino", 4000);
    await sell(user, arroz, "dino", 2000);
    await listChoosing(user, "Quincena", [yerba, arroz]);
    await listChoosing(user, "Fin de mes", [yerba, arroz]);
    await user.insert("favorites", { product_id: yerba, pinned: true, hidden: false });

    await page.goto("/favorites");
    await expect(pinned(page).getByRole("article")).toHaveCount(1);
    await expect(frequent(page).getByRole("article")).toHaveCount(1);

    // Through the app, so the page is reached again without a full reload.
    await page.getByRole("link", { name: "Ir a mis listas" }).click();
    await page.getByRole("link", { name: /Fin de mes/ }).click();
    await expect(heading(page, "Fin de mes")).toBeVisible();
    await hydrated(page);
    await button(page, "Más opciones").click();
    await page.getByRole("dialog").getByRole("button", { name: "Borrar lista" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, borrar la lista" }).click();
    await expect(page).toHaveURL(/\/lists$/);
    await page.getByRole("link", { name: "Favoritos" }).click();

    await expect(card(page, "Arroz 1 kg")).toHaveCount(0);
    await expect(frequent(page)).toHaveCount(0);
    await expect(pinned(page).getByRole("article", { name: "Yerba 1 kg" })).toContainText(
      "Elegido en 1 lista",
    );
  });

  test("the most used come first, and a product chosen twice in one list does not count", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await chosen(user, "Aceite 1 l", 2);
    await chosen(user, "Zapallo 1 kg", 3);
    await chosen(user, "Fideos 500 g", 2);
    const twice = await product(user, "Harina 1 kg");
    await sell(user, twice, "dino", 900);
    await listChoosing(user, "Repetida", [twice, twice]);

    await page.goto("/favorites");

    await expect(frequent(page).getByRole("heading", { level: 3 })).toHaveText([
      "Zapallo 1 kg",
      "Aceite 1 l",
      "Fideos 500 g",
    ]);
    await expect(card(page, "Harina 1 kg")).toHaveCount(0);
  });

  test("shows the cheaper store, or says there is no price", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    const both = await product(user, "Yerba 1 kg");
    await sell(user, both, "dino", 5200);
    await sell(user, both, "carrefour", 4800);
    // Known in a store, but no price was ever seen.
    const unpriced = await product(user, "Sal fina 500 g");
    await user.insert(
      "store_products",
      { product_id: unpriced, store: "dino", store_product_id: `dino-${unpriced}` },
      "fake-service-key",
    );
    await listChoosing(user, "Uno", [both, unpriced]);
    await listChoosing(user, "Dos", [both, unpriced]);

    await page.goto("/favorites");

    await expect(card(page, "Yerba 1 kg")).toContainText("$ 4.800,00");
    await expect(card(page, "Yerba 1 kg")).toContainText("Carrefour");
    await expect(card(page, "Yerba 1 kg")).not.toContainText("$ 5.200,00");
    await expect(card(page, "Sal fina 500 g")).toContainText("Sin precio por ahora");
    await expect(card(page, "Sal fina 500 g")).not.toContainText("$");
  });
});

test.describe("pin and hide", () => {
  test("undoing the hiding of a pinned product brings the pin back", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await chosen(user, "Yerba 1 kg", 2);
    await user.insert("favorites", { product_id: yerba, pinned: true, hidden: false });
    await page.goto("/favorites");
    await hydrated(page);

    await card(page, "Yerba 1 kg").getByRole("button", { name: "Ocultar" }).click();
    await expect.poll(marks(user)).toEqual([{ product_id: yerba, pinned: false, hidden: true }]);
    await button(page, "Deshacer").click();

    await expect(pinned(page).getByRole("article", { name: "Yerba 1 kg" })).toBeVisible();
    await expect.poll(marks(user)).toEqual([{ product_id: yerba, pinned: true, hidden: false }]);
    await page.reload();
    await expect(pinned(page).getByRole("article", { name: "Yerba 1 kg" })).toBeVisible();
  });

  test("a pinned product no list uses stays until it is unpinned", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await chosen(user, "Yerba 1 kg", 0);
    await user.insert("favorites", { product_id: yerba, pinned: true, hidden: false });
    await page.goto("/favorites");
    await expect(card(page, "Yerba 1 kg")).toContainText("No está en ninguna lista");
    await hydrated(page);

    await card(page, "Yerba 1 kg").getByRole("button", { name: "Fijado" }).click();

    await expect(empty(page)).toBeVisible();
    await expect.poll(marks(user)).toEqual([{ product_id: yerba, pinned: false, hidden: false }]);
    await page.reload();
    await expect(empty(page)).toBeVisible();
  });

  test("the undo message leaves after a few seconds and the product stays hidden", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await chosen(user, "Yerba 1 kg", 2);
    await chosen(user, "Leche 1 l", 2);
    await page.clock.install();
    await page.goto("/favorites");
    await hydrated(page);

    await card(page, "Yerba 1 kg").getByRole("button", { name: "Ocultar" }).click();
    const message = page.getByText("Ocultaste Yerba 1 kg.");
    await expect(message).toBeVisible();
    // The pointer is nowhere near the message, so nothing holds it open.
    await page.mouse.move(0, 0);
    await page.clock.fastForward(9000);

    await expect(message).toHaveCount(0);
    await expect(button(page, "Deshacer")).toHaveCount(0);
    await expect(card(page, "Yerba 1 kg")).toHaveCount(0);
    await expect(button(page, "Ver productos ocultos (1)")).toBeVisible();
    await expect.poll(marks(user)).toEqual([{ product_id: yerba, pinned: false, hidden: true }]);
  });

  test("a hide that cannot be saved brings the product back, and works on a second try", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await chosen(user, "Yerba 1 kg", 2);
    await page.goto("/favorites");
    await hydrated(page);
    await user.fail({ listsWrite: true });

    await card(page, "Yerba 1 kg").getByRole("button", { name: "Ocultar" }).click();

    await expect(page.getByText("No pudimos guardar el cambio")).toBeVisible();
    await expect(card(page, "Yerba 1 kg")).toBeVisible();
    await expect(button(page, "Deshacer")).toHaveCount(0);
    await expect(button(page, "Ver productos ocultos (1)")).toHaveCount(0);
    expect(await marks(user)()).toEqual([]);

    await user.fail({});
    await card(page, "Yerba 1 kg").getByRole("button", { name: "Ocultar" }).click();

    await expect(page.getByText("No pudimos guardar el cambio")).toHaveCount(0);
    await expect.poll(marks(user)).toEqual([{ product_id: yerba, pinned: false, hidden: true }]);
  });

  test("the hidden products can be opened by their address and left with the back arrow", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    const yerba = await chosen(user, "Yerba 1 kg", 2);
    await chosen(user, "Leche 1 l", 2);
    await user.insert("favorites", { product_id: yerba, pinned: false, hidden: true });

    await page.goto("/favorites?view=hidden");
    await expect(heading(page, "Ocultos")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(card(page, "Yerba 1 kg")).toContainText("No aparece en tus favoritos");
    await hydrated(page);

    // The arrow in the header; the button at the bottom has the same name.
    await page.getByRole("banner").getByRole("button", { name: "Volver a favoritos" }).click();

    await expect(page).toHaveURL(/\/favorites$/);
    await expect(heading(page, "Favoritos")).toBeVisible();
    await expect(card(page, "Leche 1 l")).toBeVisible();
    await expect(card(page, "Yerba 1 kg")).toHaveCount(0);
  });
});

test.describe("page states and access", () => {
  // DED-53: now and then the retry never finishes and the button stays disabled
  // (4 of 160 runs on this page). Turn on when the bug is fixed.
  test.fixme("a failed load can be retried", async ({ page, request, baseURL }) => {
    const user = await signIn(page, request, baseURL!);
    await chosen(user, "Yerba 1 kg", 2);
    await user.fail({ listsRead: true });
    await page.goto("/favorites");
    await expect(page.getByText("No pudimos cargar tus favoritos")).toBeVisible();
    await hydrated(page);

    await user.fail({});
    await button(page, "Intentar de nuevo").click();

    await expect(card(page, "Yerba 1 kg")).toBeVisible();
    await expect(page.getByText("No pudimos cargar tus favoritos")).toHaveCount(0);
  });

  test("while loading it says so, without claiming there are no favorites", async ({
    page,
    request,
    baseURL,
  }) => {
    const user = await signIn(page, request, baseURL!);
    await chosen(user, "Yerba 1 kg", 2);
    const hold = (holdProfileRead: boolean) =>
      request.patch(`${FAKE_SUPABASE_URL}/__fake/users/${user.id}`, { data: { holdProfileRead } });
    // The page waits for the profile first, so holding it holds the page.
    await hold(true);

    try {
      await page.goto("/favorites", { waitUntil: "commit" });
      await expect(page.getByRole("status")).toHaveText("Buscando tus favoritos…");
      await expect(empty(page)).toHaveCount(0);
      await expect(page.getByRole("article")).toHaveCount(0);
    } finally {
      await hold(false);
    }

    await expect(card(page, "Yerba 1 kg")).toBeVisible();
  });

  test("without a session it asks to sign in, and remembers where you were going", async ({
    page,
  }) => {
    await page.goto("/favorites");

    await expect(page).toHaveURL(/\/login\?next=%2Ffavorites$/);
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
  });

  // The stand-in does not reproduce row-level security: this checks that the
  // page reads as the signed-in user. `supabase/tests/rls_lists.sql` checks the rest.
  test("one account's favorites, pins and hidden products stay out of another's", async ({
    page,
    request,
    baseURL,
  }) => {
    const ana = await signIn(page, request, baseURL!);
    const yerba = await chosen(ana, "Yerba de Ana 1 kg", 2);
    const leche = await chosen(ana, "Leche de Ana 1 l", 2);
    await ana.insert("favorites", { product_id: yerba, pinned: true, hidden: false });
    await ana.insert("favorites", { product_id: leche, pinned: false, hidden: true });
    await page.goto("/favorites");
    await expect(card(page, "Yerba de Ana 1 kg")).toBeVisible();

    const beto = await signIn(page, request, baseURL!);
    await page.goto("/favorites");
    await expect(empty(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /Ver productos ocultos/ })).toHaveCount(0);
    await page.goto("/favorites?view=hidden");
    await expect(page.getByText("No tenés productos ocultos.")).toBeVisible();
    expect(await marks(beto)()).toEqual([]);
  });
});
