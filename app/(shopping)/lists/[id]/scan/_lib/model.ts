import type { CartLine } from "../../../_lib/cart";
import type { Store } from "../../../_lib/model";

// Plain data shared by the server (repository, actions) and the scan screen.

export type ScanItem = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number | null;
  /** Barcodes of the store products chosen or remembered for it. */
  barcodes: string[];
};

export type ScanData = {
  items: ScanItem[];
  cart: CartLine[];
};

/** An online price, and when it was seen. */
export type SeenPrice = { price: number; seenAt: string };

export type Lookup =
  | { status: "found"; name: string; prices: Partial<Record<Store, SeenPrice>> }
  /** Nobody we can ask knows the barcode. */
  | { status: "not-found" }
  /** We could not ask. Says nothing about the barcode. */
  | { status: "failed" };

/** What the user confirmed on screen. */
export type CartEntry = {
  /** The list item it is, if it is on the list. */
  itemId: string | null;
  /** Not on the list yet, and the user wants it there too. */
  addToList: boolean;
  name: string;
  barcode: string | null;
  store: Store;
  quantity: number;
  unitPrice: number;
};

export type SaveCartResult =
  | {
      status: "saved";
      line: CartLine;
      /** What the line said before, when it was already in the cart. */
      previous: CartLine | null;
      /** The list item created along with it. */
      addedItem: ScanItem | null;
    }
  | { status: "failed" };

/** Enough of a save to take it back. */
export type CartChange = Extract<SaveCartResult, { status: "saved" }>;
