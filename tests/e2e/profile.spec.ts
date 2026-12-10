import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./support/fake-supabase-url";

/**
 * Q-03 — the profile page (DEV-02).
 *
 * Sign-in is Google only and no test account exists, so signed-in tests run
 * against a local stand-in for Supabase (`support/fake-supabase.mjs`) with a
 * session cookie for a made-up user. They are skipped against a deployed URL.
 * Row-level security is not covered here: see `supabase/tests/rls_accounts.sql`.
 */

const REMOTE = !!process.env.VERCEL_URL;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const png = (name = "foto.png", bytes: Buffer = PNG) => ({
  name,
  mimeType: "image/png",
  buffer: bytes,
});

type NewUser = { name?: string; theme?: "light" | "dark" | "system" };
type FakeState = {
  profile: { name: string | null; theme: string; avatar_path: string | null };
  files: string[];
  signedOut: boolean;
};

async function signIn(page: Page, request: APIRequestContext, baseURL: string, user: NewUser = {}) {
  const created = await request.post(`${FAKE_SUPABASE_URL}/__fake/users`, {
    data: { name: "Ana Gómez", ...user },
  });
  expect(created.ok()).toBe(true);
  const { id, email, cookieValue } = await created.json();
  // The name @supabase/ssr derives from the Supabase host (127.0.0.1).
  await page.context().addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: baseURL }]);

  const url = `${FAKE_SUPABASE_URL}/__fake/users/${id}`;
  return {
    id: id as string,
    email: email as string,
    state: async (): Promise<FakeState> => (await request.get(url)).json(),
    set: async (data: {
      fail?: { profileRead?: boolean; profileWrite?: boolean; upload?: boolean };
      holdProfileRead?: boolean;
      signedOut?: boolean;
    }) => {
      expect((await request.patch(url, { data })).ok()).toBe(true);
    },
  };
}

const test = base.extend<{
  user: (options?: NewUser) => ReturnType<typeof signIn>;
}>({
  user: async ({ page, request, baseURL }, provide) => {
    await provide((options) => signIn(page, request, baseURL!, options));
  },
});

/** The form only reacts once React has attached to it. */
async function openProfile(page: Page) {
  await page.goto("/profile");
  await waitUntilInteractive(page);
}

async function waitUntilInteractive(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector("#profile-name");
    return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
  });
}

const nameField = (page: Page) => page.getByLabel("Nombre");
const themeOption = (page: Page, label: "Claro" | "Oscuro" | "Automático") =>
  page.getByRole("radio", { name: label });
const saveButton = (page: Page) => page.getByRole("button", { name: "Guardar cambios" });
const status = (page: Page) => page.getByRole("main").getByRole("status");
const alert = (page: Page) => page.getByRole("main").getByRole("alert");
const photo = (page: Page) => page.getByRole("img", { name: "Tu foto de perfil" });
const html = (page: Page) => page.locator("html");

async function pickPhoto(page: Page, button: string, file: ReturnType<typeof png>) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await chooser).setFiles(file);
}

test.describe("profile: signed out", () => {
  test("visiting /profile redirects to the login screen and remembers the page", async ({
    page,
  }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
  });
});

test.describe("profile: signed in", () => {
  test.skip(REMOTE, "needs the local Supabase stand-in; no test account exists for a deployment");

  test.describe("viewing", () => {
    test("is reachable from the header and shows the saved details", async ({ page, user }) => {
      const me = await user({ theme: "light" });
      await page.goto("/lists");
      await page.getByRole("link", { name: "Perfil" }).click();

      await expect(page).toHaveURL(/\/profile$/);
      await expect(page.getByRole("heading", { level: 1, name: "Tu perfil" })).toBeVisible();
      await expect(nameField(page)).toHaveValue("Ana Gómez");
      await expect(page.getByText(me.email).filter({ visible: true })).toHaveCount(1);
      await expect(themeOption(page, "Claro")).toBeChecked();
      await expect(html(page)).toHaveAttribute("data-theme", "light");
      await expect(alert(page)).toHaveCount(0);
    });

    test("a user without a photo sees the empty state", async ({ page, user }) => {
      await user();
      await openProfile(page);

      await expect(page.getByText("Todavía no tenés foto")).toBeVisible();
      await expect(page.getByRole("button", { name: "Subir una foto" })).toBeVisible();
      await expect(photo(page)).toHaveCount(0);
    });

    test("shows a skeleton while the profile is loading", async ({ page, user }) => {
      const me = await user();
      await me.set({ holdProfileRead: true });
      await page.goto("/profile", { waitUntil: "commit" });

      await expect(page.getByRole("button", { name: "Cargando tu perfil…" })).toBeDisabled();
      await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");

      await me.set({ holdProfileRead: false });
      await expect(nameField(page)).toHaveValue("Ana Gómez");
      await expect(page.getByRole("button", { name: "Cargando tu perfil…" })).toHaveCount(0);
    });

    test("a failed load shows an error, and retrying recovers", async ({ page, user }) => {
      const me = await user();
      await me.set({ fail: { profileRead: true } });
      await page.goto("/profile");

      await expect(alert(page)).toContainText("No pudimos cargar tu perfil");
      await expect(nameField(page)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();

      await me.set({ fail: {} });
      await page.getByRole("button", { name: "Intentar de nuevo" }).click();
      await expect(nameField(page)).toHaveValue("Ana Gómez");
      await expect(alert(page)).toHaveCount(0);
    });

    test("a session that is no longer valid goes back to login", async ({ page, user }) => {
      const me = await user();
      await me.set({ signedOut: true });
      await page.goto("/profile");
      await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
    });

    for (const { device, viewport } of [
      { device: "phone", viewport: { width: 390, height: 844 } },
      { device: "tablet", viewport: { width: 768, height: 1024 } },
      { device: "desktop", viewport: { width: 1280, height: 800 } },
    ]) {
      test(`on a ${device}, each control appears exactly once`, async ({ page, user }) => {
        await page.setViewportSize(viewport);
        const me = await user();
        await openProfile(page);

        await expect(page.getByText(me.email).filter({ visible: true })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Cerrar sesión" })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Subir una foto" })).toHaveCount(1);

        // With unsaved edits, saving must be possible at every width.
        await nameField(page).fill("Ana María");
        await expect(saveButton(page)).toHaveCount(1);
        await expect(saveButton(page)).toBeEnabled();
      });
    }
  });

  test.describe("name and theme", () => {
    test("saves a new name and theme, which survive a reload", async ({ page, user }) => {
      const me = await user();
      await openProfile(page);

      await nameField(page).fill("  Beto Ruiz  ");
      await themeOption(page, "Oscuro").check();
      await expect(status(page)).toHaveText("Tenés cambios sin guardar.");
      await saveButton(page).click();

      await expect(status(page)).toHaveText("Guardamos tus cambios.");
      await expect(nameField(page)).toHaveValue("Beto Ruiz");
      expect((await me.state()).profile).toMatchObject({ name: "Beto Ruiz", theme: "dark" });

      await page.reload();
      await expect(nameField(page)).toHaveValue("Beto Ruiz");
      await expect(themeOption(page, "Oscuro")).toBeChecked();
      await expect(html(page)).toHaveAttribute("data-theme", "dark");
    });

    test("the saved theme applies to other pages", async ({ page, user }) => {
      await user();
      await openProfile(page);
      await themeOption(page, "Oscuro").check();
      await saveButton(page).click();
      await expect(status(page)).toHaveText("Guardamos tus cambios.");

      await page.goto("/lists");
      await expect(html(page)).toHaveAttribute("data-theme", "dark");
    });

    test("a theme previews immediately and is dropped when leaving unsaved", async ({
      page,
      user,
    }) => {
      const me = await user({ theme: "light" });
      await openProfile(page);
      await themeOption(page, "Oscuro").check();
      await expect(html(page)).toHaveAttribute("data-theme", "dark");

      await page.getByRole("link", { name: "Volver a tus listas" }).click();
      await expect(page).toHaveURL(/\/lists$/);
      await expect(html(page)).toHaveAttribute("data-theme", "light");
      expect((await me.state()).profile.theme).toBe("light");
    });

    test("Automático leaves the colours to the device", async ({ page, user }) => {
      await user({ theme: "dark" });
      await openProfile(page);
      await expect(html(page)).toHaveAttribute("data-theme", "dark");

      await themeOption(page, "Automático").check();
      await expect(html(page)).not.toHaveAttribute("data-theme");
    });

    test("an empty name is allowed and stored as no name", async ({ page, user }) => {
      const me = await user();
      await openProfile(page);
      await nameField(page).fill("   ");
      await saveButton(page).click();

      await expect(status(page)).toHaveText("Guardamos tus cambios.");
      await expect(nameField(page)).toHaveValue("");
      expect((await me.state()).profile.name).toBeNull();
    });

    test("the name stops at 100 characters", async ({ page, user }) => {
      const me = await user({ name: "" });
      await openProfile(page);
      await nameField(page).pressSequentially("a".repeat(105));
      await expect(nameField(page)).toHaveValue("a".repeat(100));
      await saveButton(page).click();

      await expect(status(page)).toHaveText("Guardamos tus cambios.");
      expect((await me.state()).profile.name).toBe("a".repeat(100));
    });

    test("a failed save keeps the edits and can be retried", async ({ page, user }) => {
      const me = await user();
      await openProfile(page);
      await me.set({ fail: { profileWrite: true } });
      await nameField(page).fill("Beto");
      await saveButton(page).click();

      await expect(alert(page)).toContainText("No pudimos guardar los cambios");
      await expect(nameField(page)).toHaveValue("Beto");
      expect((await me.state()).profile.name).toBe("Ana Gómez");

      await me.set({ fail: {} });
      await page.getByRole("button", { name: "Intentar de nuevo" }).click();
      await expect(status(page)).toHaveText("Guardamos tus cambios.");
      await expect(alert(page)).toHaveCount(0);
      expect((await me.state()).profile.name).toBe("Beto");
    });

    test("one user's changes do not show up for another", async ({
      page,
      user,
      browser,
      request,
      baseURL,
    }) => {
      const ana = await user({ name: "Ana" });
      const otherContext = await browser.newContext({ baseURL });
      const otherPage = await otherContext.newPage();
      const beto = await signIn(otherPage, request, baseURL!, { name: "Beto" });

      await openProfile(page);
      await nameField(page).fill("Ana editada");
      await saveButton(page).click();
      await expect(status(page)).toHaveText("Guardamos tus cambios.");

      await openProfile(otherPage);
      await expect(nameField(otherPage)).toHaveValue("Beto");
      await expect(otherPage.getByText(ana.email)).toHaveCount(0);
      expect((await beto.state()).profile.name).toBe("Beto");
      await otherContext.close();
    });
  });

  test.describe("photo", () => {
    test("uploads a photo, keeps it after a reload, and replaces the old file", async ({
      page,
      user,
    }) => {
      const me = await user();
      await openProfile(page);
      await pickPhoto(page, "Subir una foto", png());

      await expect(status(page)).toHaveText("Actualizamos tu foto.");
      await expect(photo(page)).toBeVisible();
      const first = (await me.state()).profile.avatar_path;
      expect(first).toMatch(new RegExp(`^${me.id}/.+\\.png$`));

      await page.reload();
      await waitUntilInteractive(page);
      // Loaded for real from the signed URL, not just present in the page.
      await expect(photo(page)).toHaveJSProperty("naturalWidth", 1);

      await pickPhoto(page, "Cambiar foto", png("otra.png"));
      await expect(status(page)).toHaveText("Actualizamos tu foto.");
      const after = await me.state();
      expect(after.profile.avatar_path).not.toBe(first);
      expect(after.files).toEqual([after.profile.avatar_path]);
    });

    test("accepts a photo over 1 MB but under the 2 MB limit", async ({ page, user }) => {
      const me = await user();
      await openProfile(page);
      const large = Buffer.concat([PNG, Buffer.alloc(1.9 * 1024 * 1024)]);
      await pickPhoto(page, "Subir una foto", png("grande.png", large));

      await expect(status(page)).toHaveText("Actualizamos tu foto.");
      expect((await me.state()).files).toHaveLength(1);
    });

    for (const { title, file, message } of [
      {
        title: "a photo over 2 MB",
        file: png("enorme.png", Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])),
        message: "Pesa más de 2 MB",
      },
      {
        title: "a file that is not an accepted image type",
        file: { name: "animada.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") },
        message: "Ese archivo no sirve como foto",
      },
      {
        title: "a text file renamed to .png",
        file: png("falsa.png", Buffer.from("this is not an image")),
        message: "Ese archivo no sirve como foto",
      },
    ]) {
      test(`rejects ${title}`, async ({ page, user }) => {
        const me = await user();
        await openProfile(page);
        await pickPhoto(page, "Subir una foto", file);

        await expect(alert(page)).toContainText("No pudimos subir tu foto");
        await expect(alert(page)).toContainText(message);
        await expect(page.getByRole("button", { name: "Elegir otra foto" })).toBeEnabled();
        expect((await me.state()).files).toEqual([]);
      });
    }

    test("a failed upload keeps the previous photo and can be retried", async ({ page, user }) => {
      const me = await user();
      await openProfile(page);
      await pickPhoto(page, "Subir una foto", png());
      await expect(status(page)).toHaveText("Actualizamos tu foto.");
      const previous = (await me.state()).profile.avatar_path;

      await me.set({ fail: { upload: true } });
      await pickPhoto(page, "Cambiar foto", png("otra.png"));
      await expect(alert(page)).toContainText("No pudimos subir tu foto");
      await expect(photo(page)).toBeVisible();
      expect((await me.state()).profile.avatar_path).toBe(previous);

      await me.set({ fail: {} });
      await pickPhoto(page, "Elegir otra foto", png("otra.png"));
      await expect(status(page)).toHaveText("Actualizamos tu foto.");
      await expect(alert(page)).toHaveCount(0);
    });
  });

  test.describe("sign-out", () => {
    test("ends the session and protects the profile again", async ({ page, user, context }) => {
      const me = await user();
      await openProfile(page);
      await page.getByRole("button", { name: "Cerrar sesión" }).click();

      await expect(page).toHaveURL(/\/login$/);
      expect((await me.state()).signedOut).toBe(true);
      const names = (await context.cookies()).map((cookie) => cookie.name);
      expect(names).not.toContain("sb-127-auth-token");
      expect(names).not.toContain("theme");

      await page.goto("/profile");
      await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
    });

    test("the login screen does not keep the signed-out user's theme", async ({ page, user }) => {
      // Known bug. Playwright reports this test once it starts passing: remove the line then.
      test.fail(true, "DED-52: the profile page re-applies the theme as it unmounts");
      await user({ theme: "dark" });
      await openProfile(page);
      await expect(html(page)).toHaveAttribute("data-theme", "dark");
      await page.getByRole("button", { name: "Cerrar sesión" }).click();

      await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
      await expect(html(page)).not.toHaveAttribute("data-theme");
    });
  });
});
