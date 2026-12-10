import { localDay } from "../../../_lib/format";
import type { Store } from "../../../_lib/model";
import type { Lookup, SeenPrice } from "./model";

// Where a scanned barcode's name and price come from: what is already saved
// first, then Carrefour live. Dino refuses the app's servers (DED-57), so its
// price only ever comes from what `pnpm sync:prices` saved.

export type SavedProduct = {
  name: string | null;
  prices: Partial<Record<Store, SeenPrice>>;
};

export type LiveAnswer =
  | ({ status: "found"; name: string } & SeenPrice)
  | { status: "not-sold" }
  | { status: "failed" };

export type Sources = {
  saved(barcode: string): Promise<SavedProduct>;
  askCarrefour(barcode: string): Promise<LiveAnswer>;
  /** Queues the barcode for the next `pnpm sync:prices`. */
  wantDinoPrice(barcode: string): Promise<void>;
};

export async function lookUp(
  sources: Sources,
  barcode: string,
  store: Store,
  now = new Date(),
  onError: (error: unknown) => void = () => {},
): Promise<Lookup> {
  let saved: SavedProduct = { name: null, prices: {} };
  let unreadable = false;
  try {
    saved = await sources.saved(barcode);
  } catch (error) {
    onError(error);
    unreadable = true;
  }

  let { name } = saved;
  const prices = { ...saved.prices };
  const seen = prices.carrefour?.seenAt;
  const fresh = seen !== undefined && localDay(new Date(seen)) === localDay(now);
  // Ask when nobody knows the name, or standing in Carrefour without today's price.
  let live: LiveAnswer | null = null;
  if (!name || (store === "carrefour" && !fresh)) {
    live = await sources.askCarrefour(barcode);
    if (live.status === "found") {
      name ??= live.name;
      prices.carrefour = { price: live.price, seenAt: live.seenAt };
    }
  }

  if (!prices.dino) {
    // Not worth failing the scan over.
    await sources.wantDinoPrice(barcode).catch(onError);
  }

  if (name) return { status: "found", name, prices };
  return unreadable || live?.status === "failed" ? { status: "failed" } : { status: "not-found" };
}
