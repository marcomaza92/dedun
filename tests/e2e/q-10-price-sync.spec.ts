import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL, FAKE_SYNC_TOKEN } from "./support/fake-supabase-url";

/**
 * Q-10 — the Dino price sync (DEV-17, DEV-18). Runs the real `pnpm sync:prices`
 * command against the app, then reads the prices it saved on screen.
 * `saved-prices.spec.ts` covers the screens from rows written by hand.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");
// The command takes seconds to start, more with every worker busy, and asks Dino
// once per second.
test.describe.configure({ timeout: 90_000 });

const QUEUE = "/api/sync/queue";
const RESULTS = "/api/sync/results";
const TOKEN = { authorization: `Bearer ${FAKE_SYNC_TOKEN}` };
const SERVICE = { authorization: "Bearer fake-service-key" };

/** Words and barcodes no other test uses: the stand-in is shared. */
// Letters only: a word such as "q4kg" would be read as a package size.
const newWord = () =>
  `q${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
const newBarcode = () => `779${Math.floor(Math.random() * 1e10).toString().padStart(10, "0")}`;

async function signIn(page: Page, request: APIRequestContext, baseURL: string, name = "Ana Gómez") {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, { data: { name } });
  expect(created.ok()).toBe(true);
  const user = (await created.json()) as { id: string; email: string; cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(user.cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: user.cookieValue, url: baseURL }]);

  const insert = async (table: string, data: object) => {
    const response = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/${table}`, {
      headers: { authorization: `Bearer ${access_token}` },
      data,
    });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { id: string }[])[0];
  };
  const makeList = async (items: string[], listName = "Compras") => {
    const list = await insert("lists", { name: listName });
    for (const item of items) await insert("list_items", { list_id: list.id, name: item });
    return list.id;
  };
  return { ...user, makeList };
}

async function stock(request: APIRequestContext, name: string, barcode: string, price: number) {
  const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [{ store: "dino", storeProductId: `dino-${barcode}`, name, barcode, price }],
  });
  expect(response.ok()).toBe(true);
}

/** While `down`, Dino answers 403 to anything mentioning these, as it does to Vercel. */
async function refuseDino(request: APIRequestContext, words: string[], down = true) {
  for (const word of words) {
    const response = await request.post(`${FAKE_SUPABASE_URL}/__fake/outages`, {
      data: { store: "dino", word, down, status: 403 },
    });
    expect(response.ok()).toBe(true);
  }
}

const dinoProduct = (name: string, barcode: string, price: number) => ({
  store: "dino",
  storeProductId: `dino-${barcode}`,
  barcode,
  name,
  brand: null,
  category: null,
  categories: [],
  price,
  listPrice: null,
  soldByWeight: false,
  structuredSize: null,
  inStock: true,
  url: "https://www.dinoonline.com.ar/x",
  imageUrl: null,
});

/** What the app saved for one typed name or barcode. */
async function savedLookups(request: APIRequestContext, term: string) {
  const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
    headers: SERVICE,
    params: { term: `eq.${term}` },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { kind: string; products: { price: number }[] }[];
}

/** The price history of one Dino product. */
async function snapshots(request: APIRequestContext, barcode: string) {
  const response = await request.get(`${FAKE_SUPABASE_URL}/rest/v1/store_products`, {
    headers: SERVICE,
    params: { store_product_id: `eq.dino-${barcode}` },
  });
  expect(response.ok()).toBe(true);
  const rows = (await response.json()) as { price_snapshots: { price: number }[] }[];
  return rows.flatMap((row) => row.price_snapshots.map((snapshot) => snapshot.price));
}

/**
 * Runs `pnpm sync:prices` with nothing but `DEDUN_URL` and `SYNC_TOKEN`, as on a
 * fresh clone. The two other variables only point Dino at the stand-in.
 */
function runCommand(url: string, token = FAKE_SYNC_TOKEN) {
  const redirect = pathToFileURL(path.resolve("tests/e2e/support/redirect-stores.mjs")).href;
  return new Promise<{ code: number; output: string }>((resolve) => {
    execFile(
      "pnpm",
      ["--silent", "sync:prices"],
      {
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          DEDUN_URL: url,
          SYNC_TOKEN: token,
          FAKE_STORES_URL: FAKE_SUPABASE_URL,
          NODE_OPTIONS: `--import ${redirect}`,
        },
        timeout: 60_000,
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
        resolve({ code, output: stdout + stderr });
      },
    );
  });
}

/**
 * The queue is built from every user's lists, including those of tests running
 * at the same time. This passes the command's requests on to the app, keeping
 * only this test's entries in the queue.
 */
async function sync(baseURL: string, mine: string[]) {
  const proxy = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const response = await fetch(new URL(req.url!, baseURL), {
      method: req.method,
      headers: {
        authorization: req.headers.authorization ?? "",
        "content-type": req.headers["content-type"] ?? "application/json",
      },
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      redirect: "manual",
    });
    let body = await response.text();
    if (req.url === QUEUE && response.ok) {
      const queue = JSON.parse(body) as Record<string, string[]>;
      for (const key of ["names", "barcodes"]) {
        queue[key] = queue[key].filter((term) => mine.some((word) => term.includes(word)));
      }
      body = JSON.stringify(queue);
    }
    res.writeHead(response.status, { "content-type": "application/json" }).end(body);
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    return await runCommand(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
  } finally {
    proxy.close();
  }
}

/** Controls only react once React has attached to them. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const element = document.querySelector("main button");
    return !!element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
}

const options = (page: Page) =>
  page.getByRole("region", { name: "Más baratos", exact: true }).getByRole("button");

test.describe("pnpm sync:prices", () => {
  test("saves what is typed in a list, and the app prices it while Dino refuses", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const barcode = newBarcode();
    await stock(request, `Yerba ${word} 1 kg`, barcode, 5990);
    const user = await signIn(page, request, baseURL!);
    // Typed untidily: the sync and the app must still agree on the name.
    const id = await user.makeList([`  Yerba    ${word.toUpperCase()} `]);

    const run = await sync(baseURL!, [word]);

    expect(run.output).toContain("Looked up 1 of 1: 1 saved, 0 not found, 0 failed.");
    expect(run.code).toBe(0);

    await refuseDino(request, [word, barcode]);
    await page.goto(`/lists/${id}`);
    await hydrated(page);
    await page.getByRole("button", { name: "Poner precio a la lista" }).click();
    await expect(page.getByText("1 de 1 productos con precio")).toBeVisible();
    await expect(page.getByText("Precio de Dino de hoy")).toBeVisible();

    await page.getByRole("link", { name: "Elegir productos" }).click();
    await expect(options(page)).toContainText("$ 5.990,00");
    await options(page).filter({ hasText: word }).click();
    await page
      .getByRole("complementary", { name: "Resumen" })
      .getByRole("button", { name: "Usar este producto" })
      .click();
    const dino = page.getByRole("region", { name: "Todo en Dino", exact: true });
    await expect(dino).toContainText("$ 5.990,00");
    await expect(dino).toContainText("Precio de Dino de hoy");
  });

  test("a second run the same day asks for nothing and duplicates no price", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const barcode = newBarcode();
    await stock(request, `Yerba ${word} 1 kg`, barcode, 5990);
    const user = await signIn(page, request, baseURL!);
    await user.makeList([`Yerba ${word}`]);

    const first = await sync(baseURL!, [word]);
    expect(first.output).toContain("Looked up 1 of 1: 1 saved");
    const second = await sync(baseURL!, [word]);

    expect(second.output).toContain("Nothing to look up: today's prices are already saved.");
    expect(second.code).toBe(0);
    expect(await snapshots(request, barcode)).toEqual([5990]);
  });

  test("refreshes the barcode of a product somebody chose", async ({ page, request, baseURL }) => {
    const word = newWord();
    const barcode = newBarcode();
    await stock(request, `Yerba ${word} 1 kg`, barcode, 5990);
    const user = await signIn(page, request, baseURL!);
    const id = await user.makeList([`Yerba ${word}`]);
    await page.goto(`/lists/${id}/choose`);
    await options(page).filter({ hasText: word }).click();
    await page
      .getByRole("complementary", { name: "Resumen" })
      .getByRole("button", { name: "Usar este producto" })
      .click();
    await expect(page.getByRole("region", { name: "Todo en Dino", exact: true })).toContainText(
      "$ 5.990,00",
    );

    const run = await sync(baseURL!, [word, barcode]);

    expect(run.output).toContain("Looked up 2 of 2: 2 saved, 0 not found, 0 failed.");
    expect((await savedLookups(request, barcode)).map((row) => row.kind)).toEqual(["barcode"]);
  });

  test("remembers that Dino sells nothing like a name, and does not ask again today", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const user = await signIn(page, request, baseURL!);
    await user.makeList([`Nada ${word}`]);

    const first = await sync(baseURL!, [word]);
    expect(first.output).toContain("Looked up 1 of 1: 0 saved, 1 not found, 0 failed.");
    expect(first.code).toBe(0);
    expect(await savedLookups(request, `nada ${word}`)).toMatchObject([{ products: [] }]);

    const second = await sync(baseURL!, [word]);
    expect(second.output).toContain("Nothing to look up");
  });

  test("stops after 3 refusals in a row, fails and saves nothing", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const names = [1, 2, 3, 4, 5].map((n) => `producto ${n} ${word}`);
    await refuseDino(request, [word]);
    const user = await signIn(page, request, baseURL!);
    await user.makeList(names);

    const run = await sync(baseURL!, [word]);

    expect(run.output).toContain("Looked up 3 of 5: 0 saved, 0 not found, 3 failed.");
    expect(run.output).toContain("Stopped: Dino refused 3 requests in a row.");
    expect(run.output).not.toContain(names[3]);
    expect(run.code).toBe(1);
    for (const name of names) expect(await savedLookups(request, name)).toEqual([]);

    // Nothing was marked as done: once Dino answers, all five are asked.
    await refuseDino(request, [word], false);
    const again = await sync(baseURL!, [word]);
    expect(again.output).toContain("Looked up 5 of 5: 0 saved, 5 not found, 0 failed.");
  });

  test("with the wrong token, says so and fails", async ({ baseURL }) => {
    const run = await runCommand(baseURL!, "not-the-token");

    expect(run.output).toContain("The app refused the token (401). Check SYNC_TOKEN.");
    expect(run.code).toBe(1);
  });
});

test.describe("the sync endpoints", () => {
  const wrong: [string, Record<string, string>][] = [
    ["no token", {}],
    ["a wrong token", { authorization: "Bearer not-the-token" }],
    ["the token without Bearer", { authorization: FAKE_SYNC_TOKEN }],
    ["part of the token", { authorization: `Bearer ${FAKE_SYNC_TOKEN.slice(0, -1)}` }],
  ];

  for (const [what, headers] of wrong) {
    test(`answer 401 to ${what} and write nothing`, async ({ request }) => {
      const term = `yerba ${newWord()}`;
      const barcode = newBarcode();

      const queue = await request.get(QUEUE, { headers, maxRedirects: 0 });
      const results = await request.post(RESULTS, {
        headers,
        maxRedirects: 0,
        data: {
          results: [{ kind: "name", term, products: [dinoProduct("Yerba", barcode, 100)] }],
        },
      });

      for (const response of [queue, results]) {
        expect(response.status()).toBe(401);
        expect(await response.json()).toEqual({ error: "unauthorized" });
      }
      expect(await savedLookups(request, term)).toEqual([]);
      expect(await snapshots(request, barcode)).toEqual([]);
    });
  }

  test("give a queue with typed names and nothing about who typed them", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const secret = newWord();
    const user = await signIn(page, request, baseURL!, `Persona ${secret}`);
    const listId = await user.makeList([`Yerba ${word}`], `Lista ${secret}`);

    const response = await request.get(QUEUE, { headers: TOKEN });

    expect(response.status()).toBe(200);
    const text = await response.text();
    const queue = JSON.parse(text) as { names: unknown[]; barcodes: unknown[] };
    expect(Object.keys(queue).sort()).toEqual(["barcodes", "names"]);
    expect(queue.names).toContain(`yerba ${word}`);
    expect([...queue.names, ...queue.barcodes].every((term) => typeof term === "string")).toBe(true);
    for (const value of [secret, user.id, user.email, listId]) {
      expect(text).not.toContain(value);
    }
  });

  test("keep one price per day when the same results are sent twice", async ({ request }) => {
    const term = `yerba ${newWord()}`;
    const barcode = newBarcode();
    const send = (price: number) =>
      request.post(RESULTS, {
        headers: TOKEN,
        data: {
          results: [{ kind: "name", term, products: [dinoProduct("Yerba 1 kg", barcode, price)] }],
        },
      });

    expect((await send(5990)).status()).toBe(200);
    expect((await send(6100)).status()).toBe(200);

    expect(await snapshots(request, barcode)).toEqual([6100]);
    expect(await savedLookups(request, term)).toMatchObject([{ products: [{ price: 6100 }] }]);
  });

  test("refuse a whole batch when one product in it is not from Dino", async ({ request }) => {
    const good = `yerba ${newWord()}`;
    const bad = `azucar ${newWord()}`;
    const barcode = newBarcode();

    const response = await request.post(RESULTS, {
      headers: TOKEN,
      data: {
        results: [
          { kind: "name", term: good, products: [dinoProduct("Yerba", barcode, 100)] },
          {
            kind: "name",
            term: bad,
            products: [
              { ...dinoProduct("Azúcar", newBarcode(), 100), url: "https://example.com/x" },
            ],
          },
        ],
      },
    });

    expect(response.status()).toBe(400);
    expect(await savedLookups(request, good)).toEqual([]);
    expect(await savedLookups(request, bad)).toEqual([]);
    expect(await snapshots(request, barcode)).toEqual([]);
  });
});

test.describe("saved prices on screen", () => {
  test("a product not synced yet gets its Dino price after the next sync", async ({
    page,
    request,
    baseURL,
  }) => {
    const word = newWord();
    const barcode = newBarcode();
    await stock(request, `Yerba ${word} 1 kg`, barcode, 5990);
    await refuseDino(request, [word, barcode]);
    const user = await signIn(page, request, baseURL!);
    const id = await user.makeList([`Yerba ${word}`]);

    await page.goto(`/lists/${id}/choose`);
    // Nothing from Carrefour either, so the whole screen says what is missing.
    await expect(
      page.getByRole("heading", { name: "Todavía no tenemos el precio de Dino" }),
    ).toBeVisible();

    // The owner's computer is not refused.
    await refuseDino(request, [word, barcode], false);
    expect((await sync(baseURL!, [word])).output).toContain("1 saved");
    await refuseDino(request, [word, barcode]);

    await page.reload();
    await expect(options(page)).toContainText("$ 5.990,00");
    await expect(options(page)).toContainText("Precio de Dino de hoy");
  });

  for (const [daysAgo, label, old] of [
    [1, "Precio de Dino de ayer", false],
    [7, "Precio de Dino de hace 7 días", false],
    [8, "Precio de Dino de hace 8 días", true],
  ] as const) {
    test(`a price saved ${daysAgo} days ago is ${old ? "" : "not "}marked as old`, async ({
      page,
      request,
      baseURL,
    }) => {
      const word = newWord();
      const barcode = newBarcode();
      await refuseDino(request, [word, barcode]);
      const saved = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/synced_lookups`, {
        headers: SERVICE,
        data: {
          store: "dino",
          kind: "name",
          term: `yerba ${word}`,
          fetched_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
          products: [dinoProduct(`Yerba ${word} 1 kg`, barcode, 5990)],
        },
      });
      expect(saved.ok()).toBe(true);
      const user = await signIn(page, request, baseURL!);
      const id = await user.makeList([`Yerba ${word}`]);

      await page.goto(`/lists/${id}/choose`);

      await expect(options(page)).toContainText(label);
      await expect(options(page)).toContainText("$ 5.990,00");
      if (old) await expect(options(page)).toContainText("(viejo)");
      else await expect(options(page)).not.toContainText("(viejo)");
    });
  }
});
