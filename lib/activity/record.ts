import type { SupabaseClient } from "@supabase/supabase-js";

// `product_events` (PTS section 5): what the user does with products. The
// dashboard's top five scores it (section 10).

export type ActivityKind = "added" | "selected" | "purchased";

/**
 * Notes one event per product, as the signed-in user. Never throws: a missing
 * note must not undo or fail the thing the user actually did.
 */
export async function recordActivity(
  db: SupabaseClient,
  kind: ActivityKind,
  productIds: readonly (string | null)[],
  occurredAt = new Date().toISOString(),
): Promise<void> {
  const ids = [...new Set(productIds.filter((id) => id !== null))];
  if (ids.length === 0) return;
  try {
    const { error } = await db
      .from("product_events")
      .insert(ids.map((id) => ({ product_id: id, kind, occurred_at: occurredAt })));
    if (error) console.error(`could not note "${kind}" activity`, error.message);
  } catch (error) {
    console.error(`could not note "${kind}" activity`, error);
  }
}
