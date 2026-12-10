import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * DEV-09 — the product choice screen, against the local Supabase stand-in.
 * Search results are put in the browser's saved pricing, so no store is called.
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
  return { cookieValue, insert };
}

type Product = { store: "dino" | "carrefour"; name: string; price: number; barcode?: string };

const product = ({ store, name, price, barcode }: Product) => ({
  store,
  storeProductId: `${store}-${name}`,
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

/** A list with these products, each with its search already answered. */
async function listWith(
  page: Page,
  request: APIRequestContext,
  baseURL: string,
  entries: { name: string; stores: object }[],
) {
  const user = await newUser(request);
  const list = await user.insert<{ id: string }>("lists", { name: "Compras" });
  const results: object[] = [];
  for (const { name, stores } of entries) {
    const item = await user.insert<{ id: string }>("list_items", { list_id: list.id, name });
    results.push({ listId: list.id, itemId: item.id, query: name, stores });
  }
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: user.cookieValue, url: baseURL }]);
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
  return list.id;
}

const column = (page: Page, name: "Populares" | "Más baratos") =>
  page.getByRole("region", { name });
const summary = (page: Page) => page.getByRole("complementary", { name: "Resumen" });

test("shows both rankings, saves the choice and adds up each store", async ({
  page,
  request,
  baseURL,
}) => {
  const id = await listWith(page, request, baseURL!, [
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
  const totals = page.getByRole("main");
  await expect(totals).toContainText("$ 6.990,00");
  await expect(totals).toContainText("$ 6.150,00");

  await page.getByRole("link", { name: "Volver a la lista" }).last().click();
  await expect(page.getByRole("row").filter({ hasText: "Yerba 1 kg" })).toContainText(
    "$ 6.150,00",
  );
});

test("a skipped product can be reviewed later", async ({ page, request, baseURL }) => {
  const id = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(YERBA) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await page.getByRole("button", { name: "Omitir" }).click();
  await expect(page.getByRole("heading", { name: "Elegiste 0 de 1 producto" })).toBeVisible();
  await page.getByRole("button", { name: "Revisar los omitidos" }).click();
  await expect(page.getByRole("heading", { name: "Yerba 1 kg" })).toBeVisible();
});

test("no options offers searching with other words", async ({ page, request, baseURL }) => {
  const id = await listWith(page, request, baseURL!, [{ name: "Xyz", stores: answered([]) }]);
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
  const id = await listWith(page, request, baseURL!, [{ name: "Yerba", stores: failed }]);
  await page.goto(`/lists/${id}/choose`);

  await expect(
    page.getByRole("heading", { name: "No pudimos buscar en las tiendas" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeVisible();
  await expect(page.getByText("No encontramos opciones")).toHaveCount(0);
});

test("on a phone the two lists are tabs", async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const id = await listWith(page, request, baseURL!, [
    { name: "Yerba 1 kg", stores: answered(YERBA) },
  ]);
  await page.goto(`/lists/${id}/choose`);

  await expect(column(page, "Populares")).toBeVisible();
  await expect(column(page, "Más baratos")).toBeHidden();
  await page.getByRole("button", { name: "Más baratos", exact: true }).click();
  await expect(column(page, "Más baratos")).toBeVisible();
  await expect(column(page, "Populares")).toBeHidden();
});
