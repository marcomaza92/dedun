import type { FetchLike } from "./http";
import { isRecord, num } from "./parse";

// Two protections (PTS sections 4 and 16):
// - a per-user search quota, so one account cannot hammer the stores;
// - a cap on requests in flight per store, shared by every user of the instance.
//
// The quota uses fixed windows aligned to the clock, in memory or in Postgres
// (`take_store_searches`), with the same arithmetic in both.

export interface QuotaResult {
  allowed: boolean;
  remaining: number;
  /** Epoch milliseconds when the current window ends. */
  resetAt: number;
}

export interface QuotaStore {
  /** Spend `cost` from the key's budget, or refuse without spending anything. */
  take(key: string, cost: number, limit: number, windowMs: number): Promise<QuotaResult>;
}

export function createMemoryQuota(now: () => number = Date.now): QuotaStore {
  const windows = new Map<string, { start: number; used: number }>();
  return {
    async take(key, cost, limit, windowMs) {
      const start = Math.floor(now() / windowMs) * windowMs;
      const resetAt = start + windowMs;

      // Windows from the past are dead weight; drop them as we go.
      for (const [other, entry] of windows) {
        if (entry.start < start) windows.delete(other);
      }
      const entry = windows.get(key) ?? { start, used: 0 };
      if (cost > limit || entry.used + cost > limit) {
        return { allowed: false, remaining: Math.max(limit - entry.used, 0), resetAt };
      }
      entry.used += cost;
      windows.set(key, entry);
      return { allowed: true, remaining: limit - entry.used, resetAt };
    },
  };
}

export interface SupabaseQuotaOptions {
  url: string;
  serviceRoleKey: string;
  fetch?: FetchLike;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shared across serverless instances. Needs the `take_store_searches` migration. */
export function createSupabaseQuota(options: SupabaseQuotaOptions): QuotaStore {
  const doFetch = options.fetch ?? fetch;
  return {
    async take(key, cost, limit, windowMs) {
      if (!UUID.test(key)) throw new Error("The quota key must be a user id (uuid)");
      const response = await doFetch(`${options.url.replace(/\/$/, "")}/rest/v1/rpc/take_store_searches`, {
        method: "POST",
        headers: {
          apikey: options.serviceRoleKey,
          authorization: `Bearer ${options.serviceRoleKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          p_user_id: key,
          p_cost: cost,
          p_limit: limit,
          p_window_seconds: Math.round(windowMs / 1000),
        }),
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Quota service answered ${response.status}`);
      const rows: unknown = await response.json();
      const row = Array.isArray(rows) ? rows[0] : undefined;
      const resetAt = isRecord(row) && typeof row.reset_at === "string" ? Date.parse(row.reset_at) : NaN;
      const remaining = isRecord(row) ? num(row.remaining) : undefined;
      if (!isRecord(row) || typeof row.allowed !== "boolean" || remaining === undefined || Number.isNaN(resetAt)) {
        throw new Error("Quota service answered in an unknown shape");
      }
      return { allowed: row.allowed, remaining, resetAt };
    },
  };
}

/**
 * Use the shared quota, and keep limiting per instance if it is unreachable.
 * A broken quota table must slow searches down, not stop them or remove the limit.
 */
export function createFallbackQuota(
  primary: QuotaStore,
  fallback: QuotaStore,
  onError: (error: unknown) => void = () => {},
): QuotaStore {
  return {
    async take(key, cost, limit, windowMs) {
      try {
        return await primary.take(key, cost, limit, windowMs);
      } catch (error) {
        onError(error);
        return fallback.take(key, cost, limit, windowMs);
      }
    },
  };
}

/** At most `size` tasks run at once; the rest wait their turn in order. */
export class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly size: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.size) {
      this.active++;
    } else {
      // The slot is handed over by whoever finishes, so `active` never passes `size`.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}
