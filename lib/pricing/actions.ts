"use server";

import { priceBatch } from "@/lib/pricing/batch";
import type { BatchResponse } from "@/lib/pricing/types";
import { getStoreService } from "@/lib/stores";
import { createClient } from "@/lib/supabase/server";

/**
 * Prices up to 20 items for the signed-in user. The user id for the search
 * limit comes from the session. Anything the stores or the quota get wrong is
 * returned per item and store, so the browser can keep what worked.
 */
export async function priceListBatch(items: unknown): Promise<BatchResponse> {
  let userId: string | undefined;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    userId = data.user?.id;
  } catch {
    // Missing config or an unreachable auth service: treat as signed out.
  }
  if (!userId) return { ok: false, reason: "unauthenticated" };
  return priceBatch(getStoreService(), userId, items);
}
