import { createClient } from "@supabase/supabase-js";
import { createCarrefourAdapter } from "./carrefour";
import { createDinoAdapter } from "./dino";
import {
  createFallbackQuota,
  createMemoryQuota,
  createSupabaseQuota,
  type QuotaStore,
} from "./limits";
import { withSavedPrices } from "./saved";
import { createSupabaseSavedLookups } from "./saved-repository";
import { createStoreService, type StoreService } from "./service";
import type { StoreAdapter } from "./types";

export { StoreError, type StoreErrorKind } from "./errors";
export type { StoreOutcome, StoreService } from "./service";
export type * from "./types";

let adapters: StoreAdapter[] | undefined;
let service: StoreService | undefined;

/** One adapter per store for the life of the server instance (they cache the Carrefour region). */
export function getStoreAdapters(): StoreAdapter[] {
  adapters ??= [createDinoAdapter(), createCarrefourAdapter()];
  return adapters;
}

function createQuota(): QuotaStore {
  const memory = createMemoryQuota();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return memory;
  return createFallbackQuota(createSupabaseQuota({ url, serviceRoleKey }), memory, (error) => {
    // Server log only. The per-instance limit keeps working meanwhile.
    console.error("[stores] shared search quota unavailable, limiting per instance", error);
  });
}

/**
 * The service server code should use. It needs a signed-in user's id for the
 * per-user search limit, so call it from a server action or route handler
 * after checking the session, never with a value the browser sent.
 */
export function getStoreService(): StoreService {
  service ??= createService();
  return service;
}

function createService(): StoreService {
  const live = createStoreService({ adapters: getStoreAdapters(), quota: createQuota() });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return live;
  const db = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return withSavedPrices(live, createSupabaseSavedLookups(db), (error) => {
    console.error("[stores] saved Dino prices unavailable", error);
  });
}
