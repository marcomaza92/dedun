import { BATCH_SIZE } from "@/lib/pricing/types";
import { refreshItems } from "./actions";

/**
 * Takes remembered products and today's prices, a batch at a time. `false` when
 * some known product could not be priced.
 */
export async function refreshRemembered(listId: string, itemIds: string[]): Promise<boolean> {
  let complete = true;
  for (let at = 0; at < itemIds.length; at += BATCH_SIZE) {
    const result = await refreshItems(listId, itemIds.slice(at, at + BATCH_SIZE)).catch(
      () => ({ status: "failed" }) as const,
    );
    if (result.status === "failed") return false;
    if (result.failed > 0) complete = false;
  }
  return complete;
}
