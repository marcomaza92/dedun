// Plain data shared by the server (repository, actions) and the screens.
import type { CartLine } from "./cart";

export type Person = { id: string; name: string };
export type Measure = { id: string; name: string };

/** What a user can change about one product on a list. */
export type ItemFields = {
  name: string;
  /** Empty means no category. */
  category: string;
  quantity: number;
  /** Typed by hand. `null` means no price yet. */
  unitPrice: number | null;
  measureId: string | null;
  /** Person id → how many of the quantity are theirs. Zeros are left out. */
  split: Record<string, number>;
};

export type Item = ItemFields & {
  id: string;
  /** Bumped by the database on every update; a save must name the one it read. */
  version: number;
  /** A store product was chosen, so the price is not for the size in the name. */
  matched?: boolean;
};

export type ShoppingList = {
  id: string;
  name: string;
  version: number;
  items: Item[];
};

export type ListDetail = {
  list: ShoppingList;
  people: Person[];
  measures: Measure[];
  /** What has been scanned into the cart. */
  cart: CartLine[];
};

export type ListSummary = {
  id: string;
  name: string;
  itemCount: number;
  total: number;
  editedAt: string;
};

export type Store = "dino" | "carrefour";

export type NewPurchaseLine = {
  name: string;
  /** Empty means no category. */
  category: string;
  quantity: number;
  /** `null` means the price is not known. */
  unitPrice: number | null;
};

/** A session of the old calculator, ready to be saved as a purchase. */
export type PurchaseImport = {
  /** Identifies the session, so it is imported only once. */
  key: string;
  name: string;
  /** Calendar date, `YYYY-MM-DD`. */
  date: string;
  lines: NewPurchaseLine[];
};

export type ImportResult = "imported" | "duplicate" | "failed";

export type PurchaseSummary = {
  id: string;
  /** `null` for an imported purchase, or once its list is deleted. */
  listId: string | null;
  name: string | null;
  /** Calendar date, `YYYY-MM-DD`. */
  purchasedAt: string;
  total: number;
};

export type History = {
  active: ListSummary[];
  purchases: PurchaseSummary[];
};

export type SaveItemResult =
  | { status: "saved"; item: Item }
  /** Someone else saved first. Nothing was written. `current` is null if they removed it. */
  | { status: "conflict"; current: Item | null }
  /** `version` is set when the product was saved but its split was not: retry with it. */
  | { status: "failed"; version?: number };

export type RemoveItemResult =
  | { status: "removed" }
  | { status: "conflict"; current: Item | null }
  | { status: "failed" };

export type RenameResult =
  | { status: "saved"; name: string; version: number }
  | { status: "conflict"; name: string; version: number }
  | { status: "failed" };
