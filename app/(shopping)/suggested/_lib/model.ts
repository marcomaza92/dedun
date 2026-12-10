import type { SeasonCategory, SeasonRule } from "./season";

// Plain data shared by the server (repository, actions) and the screen.

/** A product the user is expected to buy next month, before the season factor. */
export type Candidate = {
  key: string;
  name: string;
  /** As typed on the list it was bought from. Empty means no category. */
  category: string;
  seasonCategory: SeasonCategory | null;
  /** Median days between purchases. */
  everyDays: number;
  /** `YYYY-MM-DD`, always within the suggested month. */
  dueOn: string;
  /** The measure it was bought in the last time. */
  measureId: string | null;
  /** Median quantity of the last three purchases in that measure. May have decimals. */
  usual: number;
};

/** One product of a list about to be created. */
export type NewListRow = {
  name: string;
  category: string;
  quantity: number;
  measureId: string | null;
};

/** What to start from when there is too little history to predict. */
export type StartOption = {
  kind: "list" | "favorites";
  /** The list's name; `null` for favorites. */
  name: string | null;
  rows: NewListRow[];
};

export type Suggested =
  /** Nothing was ever marked as bought. */
  | { kind: "no-purchases" }
  | {
      kind: "ready";
      /** The suggested month, 1 to 12. */
      month: number;
      candidates: Candidate[];
      /** Measure id → name, to say what a candidate's quantity counts. */
      measureNames: Record<string, string>;
      /** The user's own season factors; the rest are defaults. */
      rules: SeasonRule[];
      /** Whether any product was bought on two different days. */
      hasPattern: boolean;
      /** Filled only when there is no candidate. */
      options: StartOption[];
    };
