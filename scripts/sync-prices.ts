import { createDinoAdapter } from "@/lib/stores/dino";
import { createSyncApi } from "@/lib/sync/client";
import { formatSummary, runSync } from "@/lib/sync/run";

// `pnpm sync:prices`: Dino refuses the servers the app runs on, so its prices
// are read from this computer and sent to the app. Needs only DEDUN_URL and
// SYNC_TOKEN. See docs/sync-prices.md.

async function main() {
  // The first file to set a name wins, and the shell wins over both.
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const url = process.env.DEDUN_URL?.trim();
  const token = process.env.SYNC_TOKEN?.trim();
  if (!url || !token) {
    throw new Error("Set DEDUN_URL and SYNC_TOKEN in .env (see .env.sample).");
  }

  const summary = await runSync({
    api: createSyncApi({ url, token }),
    // No retries: a retry would be a second request within the same second.
    dino: createDinoAdapter({ http: { retries: 0 } }),
    log: console.log,
  });
  console.log(formatSummary(summary));
  if (summary.stopped) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
