import { expect, test, type Page } from "@playwright/test";

/**
 * Q-02 — sign-in with Google (DEV-01).
 *
 * Google blocks automated logins and no test account exists, so these tests
 * stop at the hand-off: the browser is sent to Supabase's authorize endpoint.
 * That request is intercepted and stubbed, so neither Supabase's hosted flow
 * nor Google is ever contacted and no user or session is created.
 */

const AUTHORIZE = "**/auth/v1/authorize**";
const LOGIN_CARD = "Ingresá a Dedun";

/** Stub the Supabase authorize endpoint and resolve with the URL the app sent us to. */
async function captureAuthorize(page: Page): Promise<() => Promise<URL>> {
  let resolveUrl!: (url: URL) => void;
  const captured = new Promise<URL>((resolve) => (resolveUrl = resolve));
  await page.route(AUTHORIZE, async (route) => {
    resolveUrl(new URL(route.request().url()));
    await route.fulfill({ status: 200, contentType: "text/html", body: "<h1>stub</h1>" });
  });
  return () => captured;
}

function redirectTarget(authorizeUrl: URL): URL {
  const redirectTo = authorizeUrl.searchParams.get("redirect_to");
  expect(redirectTo, "authorize URL carries a redirect_to").not.toBeNull();
  return new URL(redirectTo!);
}

test.describe("sign-in with Google: hand-off", () => {
  test("Continuar con Google sends the browser to Supabase with provider=google", async ({
    page,
    baseURL,
  }) => {
    const authorize = await captureAuthorize(page);
    await page.goto("/login");
    await page.getByRole("button", { name: "Continuar con Google" }).click();

    const url = await authorize();
    expect(url.pathname).toBe("/auth/v1/authorize");
    expect(url.searchParams.get("provider")).toBe("google");
    // PKCE: the app must ask for a code flow, not an implicit token.
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("s256");

    // The way back is this deployment's own callback, not a hardcoded host.
    const back = redirectTarget(url);
    expect(back.origin).toBe(new URL(baseURL!).origin);
    expect(back.pathname).toBe("/auth/callback");
    expect(back.searchParams.get("next")).toBe("/lists");
  });

  test("the button is disabled and busy while Google is opening", async ({ page }) => {
    const authorize = await captureAuthorize(page);
    // Hold the server action's response so the pending state is observable
    // deterministically, then release it explicitly.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/login", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await released;
      await route.continue();
    });

    await page.goto("/login");
    await page.getByRole("button", { name: "Continuar con Google" }).click();

    const pending = page.getByRole("button", { name: "Abriendo Google…" });
    await expect(pending).toBeDisabled();
    await expect(pending).toHaveAttribute("aria-busy", "true");

    release();
    await authorize();
  });

  test("Intentar de nuevo after a failure starts a new sign-in", async ({ page }) => {
    const authorize = await captureAuthorize(page);
    await page.goto("/login?error=google");
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();

    const url = await authorize();
    expect(url.searchParams.get("provider")).toBe("google");
  });
});

test.describe("sign-in with Google: return path", () => {
  test("a protected deep link is remembered through the login screen", async ({ page }) => {
    const authorize = await captureAuthorize(page);
    await page.goto("/lists/abc?tab=2");
    await expect(page).toHaveURL(/\/login\?next=%2Flists%2Fabc%3Ftab%3D2$/);

    await page.getByRole("button", { name: "Continuar con Google" }).click();
    const back = redirectTarget(await authorize());
    expect(back.pathname).toBe("/auth/callback");
    expect(back.searchParams.get("next")).toBe("/lists/abc?tab=2");
  });

  for (const hostile of [
    "https://evil.example/steal",
    "//evil.example/steal",
    "/\\evil.example",
    "/login",
    "/auth/callback",
  ]) {
    test(`an unsafe next=${hostile} falls back to /lists`, async ({ page }) => {
      const authorize = await captureAuthorize(page);
      await page.goto(`/login?next=${encodeURIComponent(hostile)}`);
      await page.getByRole("button", { name: "Continuar con Google" }).click();

      const back = redirectTarget(await authorize());
      expect(back.pathname).toBe("/auth/callback");
      expect(back.searchParams.get("next")).toBe("/lists");
    });
  }
});

test.describe("sign-in with Google: failure paths", () => {
  test("a callback with a code that was never issued returns to the error state", async ({
    page,
  }) => {
    await page.goto("/auth/callback?code=not-a-real-code&next=%2Flists");
    await expect(page).toHaveURL(/\/login\?error=google$/);
    await expect(
      page.getByRole("region", { name: LOGIN_CARD }).getByRole("alert"),
    ).toContainText("No pudimos ingresar con Google");
    await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toBeEnabled();
  });

  test("a callback carrying both a code and an error is treated as a failure", async ({
    page,
  }) => {
    await page.goto("/auth/callback?code=x&error=access_denied");
    await expect(page).toHaveURL(/\/login\?error=google$/);
  });

  test("a forged Supabase cookie does not grant access", async ({ context, page, baseURL }) => {
    await context.addCookies([
      {
        name: "sb-forged-auth-token",
        value: "base64-eyJhY2Nlc3NfdG9rZW4iOiJmb3JnZWQifQ",
        url: baseURL!,
      },
    ]);
    await page.goto("/lists");
    await expect(page).toHaveURL(/\/login\?next=%2Flists$/);
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
  });

  test("the error state is not shown on a clean login screen", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("region", { name: LOGIN_CARD })).toBeVisible();
    await expect(page.getByRole("region", { name: LOGIN_CARD }).getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Intentar de nuevo" })).toHaveCount(0);
  });
});
