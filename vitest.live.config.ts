import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Live checks against the real stores. Run with `pnpm test:live`; kept out of
// the default config so CI and local runs never depend on (or load) the stores.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/live/**/*.live.test.ts"],
    testTimeout: 120_000,
  },
});
