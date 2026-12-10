import type { StoreId } from "./types";

/**
 * - `blocked`: the store refused us (403, 429, or an HTML wall instead of JSON).
 * - `unavailable`: network failure, timeout or a 5xx.
 * - `bad-response`: the store answered, but not in the shape we know. The
 *   adapter is probably out of date.
 * - `region`: prices could not be confirmed for Córdoba Capital.
 * - `limit`: the per-user search limit was reached.
 * - `invalid-input`: the caller sent something we will not put in a URL.
 * - `not-synced`: the store refuses the app, and `pnpm sync:prices` has not
 *   saved an answer for this yet. Not a failure: shown as "we do not have this
 *   price yet".
 *
 * Callers turn every kind except `invalid-input` into the "price unavailable"
 * state (PTS section 16); a failed request is never an empty result.
 */
export type StoreErrorKind =
  | "blocked"
  | "unavailable"
  | "bad-response"
  | "region"
  | "limit"
  | "invalid-input"
  | "not-synced";

export class StoreError extends Error {
  readonly kind: StoreErrorKind;
  readonly store: StoreId | null;
  /** Milliseconds until a retry can work. Set for `limit`. */
  readonly retryAfterMs?: number;

  constructor(
    kind: StoreErrorKind,
    store: StoreId | null,
    message: string,
    extra: { cause?: unknown; retryAfterMs?: number } = {},
  ) {
    super(message, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = "StoreError";
    this.kind = kind;
    this.store = store;
    this.retryAfterMs = extra.retryAfterMs;
  }
}
