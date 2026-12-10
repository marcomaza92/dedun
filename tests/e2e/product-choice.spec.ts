import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-09 and DEV-10 — choosing products, remembering them and comparing the
 * stores, against the local stand-in for Supabase and the stores. Search
 * results are put in the browser's saved pricing.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

async function newUser(request: APIRequestContext) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };

  const insert = async <T>(table: string, data: object): Promise<T> => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, {
      headers: { authorization: `Bearer ${access_token}` },
      data,
    });
    return ((await response.json()) as T[])[0];
  };
  const read = async <T>(table: string, query: string): Promise<T[]> => {
    const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/${table}?${query}`, {
      headers: { authorization: `Bearer ${access_token}` },
    });
    return (await response.json()) as T[];
  };
  return { cookieValue, insert, read };
}

type Product = { store: "dino" | "carrefour"; name: string; price: number; barcode?: string };

const storeProductId = ({ store, name, barcode }: Omit<Product, "price">) => `${store}-${barcode ?? name}`;

/** Barcodes no other test uses: the stand-in's shelves and catalog are shared. */
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

/** Puts products on the stand-in stores' shelves. */
const stock = (
  request: APIRequestContext,
  /** A `null` price takes the product off the shelf. */
  products: (Omit<Product, "price"> & { price: number | null })[],
) =>
  request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: products.map((p) => ({ ...p, storeProductId: storeProductId(p) })),
  });

const product = ({ store, name, price, barcode }: Product) => ({
  store,
  storeProductId: storeProductId({ store, name, barcode }),
  barcode: barcode ?? null,
  name,
  brand: name.split(" ")[1],
  category: null,
  categories: [],
  price,
  listPrice: null,
  soldByWeight: false,
  structuredSize: null,
  inStock: true,
  url: "https://example.test",
  imageUrl: null,
});

const found = (store: Product["store"], products: Product[]) => ({
  status: "ok",
  products: products.filter((p) => p.store === store).map(product),
  ranking: "store-default",
  fetchedAt: new Date().toISOString(),
});

const answered = (products: Product[]) => ({
  dino: found("dino", products),
  carrefour: found("carrefour", products),
});

const failed = {
  dino: { status: "error", kind: "unavailable" },
  carrefour: { status: "error", kind: "unavailable" },
};

const YERBA: Product[] = [
  { store: "dino", name: "Yerba Amanda 1 kg", price: 6990, barcode: "7790000000001" },
  { store: "carrefour", name: "Yerba Amanda 1 kg", price: 6150, barcode: "7790000000001" },
  { store: "dino", name: "Yerba Mañanita 1 kg", price: 5280 },
  { store: "carrefour", name: "Yerba Nobleza 500 g", price: 2950 },
];

type Entry = { name: string; stores: object };
type User = Awaited<ReturnType<typeof newUser>>;

/** A list with these products, each with its search already answered. */
async function listWith(
  page: Page,
  request: APIRequestContext,
  baseURL: string,
  entries: Entry[],
) {
  const user = await newUser(request);
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: user.cookieValue, url: baseURL }]);
  return addList(page, user, entries);
}

async function addList(page: Page, user: User, entries: Entry[]) {
  const list = await user.insert<{ id: string }>("lists", { name: "Compras" });
  const results: object[] = [];
  for (const { name, stores } of entries) {
    const item = await user.insert<{ id: string }>("list_items", { list_id: list.id, name });
    results.push({ listId: list.id, itemId: item.id, query: name, stores });
  }
  await page.goto("/lists");
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("dedun-pricing", 1);
        open.onupgradeneeded = () => {
          const store = open.result.createObjectStore("results", {
            keyPath: ["listId", "itemId"],
          });
          store.createIndex("listId", "listId");
        };
        open.onsuccess = () => {
          const tx = open.result.transaction("results", "readwrite");
          rows.forEach((row) => tx.objectStore("results").put(row));
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      }),
    results,
  );
  return { id: list.id, user };
}

const column = (page: Page, name: "Populares" | "Más baratos") =>
  page.getByRole("region", { name });
const summary = (page: Page) => page.getByRole("complementary", { name: "Resumen" });
const card = (page: Page, name: string) => page.getByRole("region", { name });

async function pick(page: Page, name: string) {
  await column(page, "Más baratos").getByRole("button").filter({ hasText: name }).click();
  await summary(page).getByRole("button", { name: "Usar este producto" }).click();
}

/** The same product in both stores, with its own barcode. */
function inBoth(name: string, dino: number, carrefour: number): Product[] {
  const barcode = newBarcode();
  return [
    { store: "dino", name, price: dino, barcode },
    { store: "carrefour", name, price: carrefour, barcode },
  ];
}

test("shows both rankings, saves the choice and adds up each store", async ({
  page,
  request,
  baseURL,
}) => {
  await stock(request, YERBA);
  const { id } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(YERBA) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await expect(page.getByRole("heading", { name: "Yerba 1 kg" })).toBeVisible();
  await expect(column(page, "Populares").getByRole("button")).toHaveCount(3);
  const cheapest = column(page, "Más baratos").getByRole("button");
  await expect(cheapest.first()).toContainText("Yerba Mañanita 1 kg");
  await expect(cheapest.first()).toContainText("Más barato");
  await expect(cheapest.nth(1)).toContainText("Otro tamaño: 500 g");
  await expect(summary(page).getByRole("button", { name: "Elegí una opción" })).toBeDisabled();

  await cheapest.filter({ hasText: "Amanda" }).click();
  await summary(page).getByRole("button", { name: "Usar este producto" }).click();

  await expect(page.getByRole("heading", { name: "Elegiste el producto" })).toBeVisible();
  await expect(card(page, "Todo en Dino")).toContainText("$ 6.990,00");
  await expect(card(page, "Todo en Carrefour")).toContainText("$ 6.150,00");
  await expect(card(page, "Todo en Carrefour")).toContainText("Más barato");

  await page.getByRole("link", { name: "Volver a la lista" }).last().click();
  await expect(page.getByRole("row").filter({ hasText: "Yerba 1 kg" })).toContainText(
    "$ 6.150,00",
  );
});

test("a skipped product can be reviewed later", async ({ page, request, baseURL }) => {
  const { id } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(YERBA) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await page.getByRole("button", { name: "Omitir" }).click();
  await expect(page.getByRole("heading", { name: "Elegiste 0 de 1 producto" })).toBeVisible();
  await page.getByRole("button", { name: "Revisar los omitidos" }).click();
  await expect(page.getByRole("heading", { name: "Yerba 1 kg" })).toBeVisible();
});

test("no options offers searching with other words", async ({ page, request, baseURL }) => {
  const { id } = await listWith(page, request, baseURL!, [{ name: "Xyz", stores: answered([]) }]);
  await page.goto(`/lists/${id}/choose`);

  await expect(page.getByRole("heading", { name: "No encontramos opciones" })).toBeVisible();
  await page.getByRole("button", { name: "Buscar con otras palabras" }).click();
  await expect(page.getByRole("textbox", { name: "¿Qué buscás?" })).toHaveValue("Xyz");
  await page.getByRole("button", { name: "Borrar la búsqueda" }).click();
  await expect(page.getByRole("button", { name: "Buscar", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Volver a las opciones" }).last().click();
  await expect(page.getByRole("heading", { name: "No encontramos opciones" })).toBeVisible();
});

test("a failed search is not shown as no options", async ({ page, request, baseURL }) => {
  const { id } = await listWith(page, request, baseURL!, [{ name: "Yerba", stores: failed }]);
  await page.goto(`/lists/${id}/choose`);

  await expect(
    page.getByRole("heading", { name: "No pudimos buscar en las tiendas" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeVisible();
  await expect(page.getByText("No encontramos opciones")).toHaveCount(0);
});

test("on a phone the two lists are tabs", async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { id } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(YERBA) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await expect(column(page, "Populares")).toBeVisible();
  await expect(column(page, "Más baratos")).toBeHidden();
  await page.getByRole("button", { name: "Más baratos", exact: true }).click();
  await expect(column(page, "Más baratos")).toBeVisible();
  await expect(column(page, "Populares")).toBeHidden();
});

test("repricing a known list asks for no choices", async ({ page, request, baseURL }) => {
  const yerba = inBoth("Yerba Amanda 1 kg", 6990, 6150);
  await stock(request, yerba);
  const first = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(yerba) },
  ]);
  await page.goto(`/lists/${first.id}/choose`);
  await pick(page, "Amanda");
  await expect(card(page, "Todo en Dino")).toContainText("$ 6.990,00");
  await expect.poll(async () => (await first.user.read("aliases", "select=*")).length).toBe(2);

  // Next month: the same name on a new list, and new prices in the stores.
  await stock(request, [
    { ...yerba[0], price: 7200 },
    { ...yerba[1], price: 6400 },
  ]);
  const second = await addList(page, first.user, [{ name: "yerba  1 kg", stores: failed }]);
  await page.goto(`/lists/${second.id}/choose`);

  await expect(page.getByRole("heading", { name: "Elegiste el producto" })).toBeVisible();
  await expect(card(page, "Todo en Dino")).toContainText("$ 7.200,00");
  await expect(card(page, "Todo en Carrefour")).toContainText("$ 6.400,00");
  await page.getByRole("link", { name: "Volver a la lista" }).last().click();
  await expect(page.getByRole("row").filter({ hasText: "yerba" })).toContainText("$ 6.400,00");
});

test("pricing from the list fills in remembered products", async ({ page, request, baseURL }) => {
  const yerba = inBoth("Yerba Amanda 1 kg", 6990, 6150);
  await stock(request, yerba);
  const first = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(yerba) },
  ]);
  await page.goto(`/lists/${first.id}/choose`);
  await pick(page, "Amanda");
  await expect.poll(async () => (await first.user.read("aliases", "select=*")).length).toBe(2);

  const list = await first.user.insert<{ id: string }>("lists", { name: "Otra" });
  await first.user.insert("list_items", { list_id: list.id, name: "Yerba 1 kg" });
  await page.goto(`/lists/${list.id}`);
  await page.getByRole("button", { name: "Poner precio a la lista" }).click();

  // The cheaper of the two stores.
  await expect(page.getByRole("row").filter({ hasText: "Yerba 1 kg" })).toContainText(
    "$ 6.150,00",
  );
  await page.getByRole("link", { name: "Ver totales por tienda" }).click();
  await expect(page.getByRole("heading", { name: "Elegiste el producto" })).toBeVisible();
});

test("a chosen product gets today's price on a later visit", async ({
  page,
  request,
  baseURL,
}) => {
  const yerba = inBoth("Yerba Amanda 1 kg", 6990, 6150);
  await stock(request, yerba);
  const { id, user } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(yerba) },
  ]);
  await page.goto(`/lists/${id}/choose`);
  await pick(page, "Amanda");
  await expect.poll(async () => (await user.read("aliases", "select=*")).length).toBe(2);

  await request.post(`${FAKE_SUPABASE_URL}/__fake/age-prices`, {
    data: yerba.map(storeProductId),
  });
  // Carrefour, where it was chosen, went up. Dino stopped selling it.
  await stock(request, [
    { ...yerba[0], price: null },
    { ...yerba[1], price: 6400 },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await expect(card(page, "Todo en Carrefour")).toContainText("$ 6.400,00");
  await expect(card(page, "Todo en Dino")).toContainText("Falta: yerba 1 kg");
});

test("a product a store does not sell is flagged", async ({ page, request, baseURL }) => {
  const yerba = inBoth("Yerba Amanda 1 kg", 6990, 6150);
  const huevos: Product[] = [
    { store: "dino", name: "Huevos Granja 30 u", price: 8000, barcode: newBarcode() },
  ];
  await stock(request, [...yerba, ...huevos]);
  const { id } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(yerba) },
    { name: "Huevos", stores: answered(huevos) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await pick(page, "Amanda");
  await expect(page.getByRole("heading", { name: "Huevos", exact: true })).toBeVisible();
  // The comparison is reachable before everything is chosen.
  await summary(page).getByRole("button", { name: "Ver totales por tienda" }).click();
  await expect(page.getByRole("heading", { name: "Elegiste 1 de 2 productos" })).toBeVisible();
  await page.getByRole("button", { name: "Seguir eligiendo" }).click();
  await pick(page, "Granja");

  await expect(card(page, "Todo en Carrefour")).toContainText("Falta: huevos");
  await expect(card(page, "Todo en Carrefour")).toContainText("Suma solo 1 producto.");
  await expect(card(page, "Todo en Carrefour")).not.toContainText("Más barato");
  await expect(card(page, "Todo en Dino")).toContainText("Tiene los 2 productos.");
  await expect(card(page, "Combinando las dos")).toContainText("$ 14.150,00");
  await expect(card(page, "Combinando las dos")).toContainText("Ahorrás $ 840,00");
  await expect(card(page, "Combinando las dos")).toContainText("Más barato");
});

test("renaming a chosen product asks again", async ({ page, request, baseURL }) => {
  const yerba = inBoth("Yerba Amanda 1 kg", 6990, 6150);
  await stock(request, yerba);
  const { id, user } = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(yerba) },
  ]);
  await page.goto(`/lists/${id}/choose`);
  await pick(page, "Amanda");
  await expect.poll(async () => (await user.read("aliases", "select=*")).length).toBe(2);

  await page.goto(`/lists/${id}`);
  await page.getByRole("row").filter({ hasText: "Yerba 1 kg" }).getByRole("button").first().click();
  await page.getByRole("dialog").getByLabel("Producto").fill("Café molido");
  await page.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/lists/${id}/choose`);

  await expect(page.getByRole("heading", { name: "Café molido" })).toBeVisible();
});
