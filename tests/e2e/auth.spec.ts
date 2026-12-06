import { expect, test } from "@playwright/test";

test.describe("sign-in", () => {
  test("protected routes redirect to the login screen", async ({ page }) => {
    await page.goto("/lists");
    await expect(page).toHaveURL(/\/login\?next=%2Flists$/);
    await expect(
      page.getByRole("button", { name: "Continuar con Google" }),
    ).toBeVisible();
  });

  test("the home page redirects to the login screen", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("login screen is ready to sign in", async ({ page }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Armá tu lista de compras" }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Ingresá a Dedun" }).getByRole("alert")).toHaveCount(0);
  });

  test("a failed sign-in shows the error state with a retry button", async ({ page }) => {
    await page.goto("/login?error=google");
    await expect(page.getByRole("region", { name: "Ingresá a Dedun" }).getByRole("alert")).toContainText(
      "No pudimos ingresar con Google",
    );
    await expect(
      page.getByRole("button", { name: "Intentar de nuevo" }),
    ).toBeEnabled();
  });

  test("a callback without a code returns to the error state", async ({ page }) => {
    await page.goto("/auth/callback?error=access_denied");
    await expect(page).toHaveURL(/\/login\?error=google$/);
    await expect(page.getByRole("region", { name: "Ingresá a Dedun" }).getByRole("alert")).toBeVisible();
  });
});
