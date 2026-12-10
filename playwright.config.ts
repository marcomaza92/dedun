import { defineConfig, devices } from "@playwright/test";
import {
  FAKE_SUPABASE_PORT,
  FAKE_SUPABASE_URL,
  FAKE_SYNC_TOKEN,
} from "./tests/e2e/support/fake-supabase-url";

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
  // Only start local servers when no remote target is given.
  webServer: vercelUrl
    ? undefined
    : [
        {
          command: `node tests/e2e/support/fake-supabase.mjs ${FAKE_SUPABASE_PORT}`,
          url: `${FAKE_SUPABASE_URL}/health`,
          reuseExistingServer: !process.env.CI,
        },
        {
          command: `pnpm build && pnpm start --port ${port}`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
          // A local run never reaches the real project. NEXT_PUBLIC_* values
          // are fixed at build time, so they are set for the build too.
          env: {
            NEXT_PUBLIC_SUPABASE_URL: FAKE_SUPABASE_URL,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: "fake-anon-key",
            SUPABASE_SERVICE_ROLE_KEY: "fake-service-key",
            SYNC_TOKEN: FAKE_SYNC_TOKEN,
            // Nor the real stores.
            FAKE_STORES_URL: FAKE_SUPABASE_URL,
            NODE_OPTIONS: "--import ./tests/e2e/support/redirect-stores.mjs",
          },
        },
      ],
});
