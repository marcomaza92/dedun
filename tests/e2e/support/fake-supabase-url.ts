/**
 * Where the local stand-in for Supabase listens during e2e runs.
 * Set FAKE_SUPABASE_PORT (and PORT) when another checkout is running its tests.
 */
export const FAKE_SUPABASE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54399);
export const FAKE_SUPABASE_URL = `http://127.0.0.1:${FAKE_SUPABASE_PORT}`;

/** `SYNC_TOKEN` of the app under test, for `/api/sync`. */
export const FAKE_SYNC_TOKEN = "fake-sync-token";
