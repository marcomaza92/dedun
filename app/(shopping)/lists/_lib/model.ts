// Plain data shared by the server (repository, actions) and the screens.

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
};

export type ListSummary = {
  id: string;
  name: string;
  itemCount: number;
  total: number;
  editedAt: string;
};

export type PurchaseSummary = {
  id: string;
  /** `null` once the list it came from is deleted. */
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
