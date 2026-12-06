import { defineConfig, devices } from "@playwright/test";

const vercelUrl = process.env.VERCEL_URL;
const port = process.env.PORT ?? "3000";
const baseURL = vercelUrl
  ? vercelUrl.startsWith("http")
    ? vercelUrl
    : `https://${vercelUrl}`
  : `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Only start a local server when no remote target is given.
  webServer: vercelUrl
    ? undefined
    : {
        command: `pnpm build && pnpm start --port ${port}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
