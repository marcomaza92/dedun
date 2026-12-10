import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";
import { ean13, ean13Video } from "./support/barcode-video";

/**
 * DEV-19 — the camera really reads a barcode. Chromium plays a video of one as
 * its camera. `BarcodeDetector` is removed first, as in iOS Safari, so this goes
 * through the bundled reader.
 */

test.skip(!!process.env.VERCEL_URL, "needs the local Supabase stand-in");

// Its own code: the stand-in is shared between tests.
const CODE = ean13("779555000001");
const video = join(tmpdir(), `dedun-barcode-${CODE}.y4m`);
writeFileSync(video, ean13Video(CODE));

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${video}`,
    ],
  },
});

test("a barcode in front of the camera is looked up, with nothing loaded from elsewhere", async ({
  page,
  request,
  baseURL,
}) => {
  const requested: string[] = [];
  page.on("request", (sent) => requested.push(sent.url()));
  await page.addInitScript(() => {
    delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
  });

  await request.post(`${FAKE_SUPABASE_URL}/__fake/stores`, {
    data: [
      {
        store: "carrefour",
        storeProductId: `carrefour-${CODE}`,
        name: "Aceite de girasol 900 ml",
        barcode: CODE,
        price: 4100,
      },
    ],
  });
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez" },
  });
  const { cookieValue } = (await created.json()) as { cookieValue: string };
  const { access_token } = JSON.parse(
    Buffer.from(cookieValue.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  await page
    .context()
    .addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL! }]);
  const list = await request.post(`${FAKE_SUPABASE_URL}/rest/v1/lists`, {
    headers: { authorization: `Bearer ${access_token}` },
    data: { name: "Compras" },
  });
  const [{ id }] = (await list.json()) as { id: string }[];

  await page.goto(`/lists/${id}/scan`);
  await page.getByRole("radio", { name: "Carrefour" }).check();
  await page.getByRole("button", { name: "Empezar a escanear" }).click();

  // The reader is a few hundred kilobytes of WebAssembly: give it time to start.
  await expect(page.getByRole("heading", { name: "Aceite de girasol 900 ml" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByLabel("Precio en góndola")).toHaveValue("4.100,00");

  const elsewhere = requested.filter(
    (url) => url.startsWith("http") && new URL(url).origin !== new URL(baseURL!).origin,
  );
  expect(elsewhere).toEqual([]);
  expect(requested.some((url) => url.endsWith(".wasm"))).toBe(true);
});
