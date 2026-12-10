import type { UnitPrice } from "@/lib/measures";
import type { StoreId } from "@/lib/stores/types";

// Plain data shared by the server (repository, actions) and the screen.

/** What the user decided about a product. `none` leaves it to their activity. */
export type FavoriteState = "pinned" | "hidden" | "none";

export type Offer = { store: StoreId; price: number; unitPrice: UnitPrice | null };

export type FavoriteProduct = {
  productId: string;
  name: string;
  /** The latest price seen, in the cheaper store. `null` when none was ever seen. */
  offer: Offer | null;
  /** In how many of the user's lists it is chosen. */
  lists: number;
  state: FavoriteState;
};
