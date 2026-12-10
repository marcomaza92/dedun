import type { BaseUnit, MeasureKind } from "@/lib/measures";

// Plain data shared by the server (repository, actions) and the choice screen.

export type MatchStatus = "matched" | "needs_choice" | "not_found" | "skipped";

export type ItemMeasure = {
  name: string;
  kind: MeasureKind;
  /** Fixed measures only. */
  amount: number | null;
  baseUnit: BaseUnit | null;
};

export type ChoiceItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  version: number;
  matchStatus: MatchStatus;
  measure: ItemMeasure | null;
};

/** One line of the user's purchase history, as far as ranking needs it. */
export type BoughtLine = { name: string; barcode: string | null };

export type ChoiceData = {
  items: ChoiceItem[];
  bought: BoughtLine[];
};

export type MatchResult =
  | { status: "saved"; version: number }
  /** The product changed or was removed somewhere else. Nothing was written. */
  | { status: "conflict" }
  | { status: "failed" };

export type LookupResult =
  | { status: "found"; price: number }
  | { status: "missing" }
  | { status: "failed" };
