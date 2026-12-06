import { StoreError } from "./errors";
import type { StoreId } from "./types";

export type FetchLike = typeof fetch;

export interface HttpOptions {
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Extra attempts after a network failure or 5xx. Default 1. */
  retries?: number;
  signal?: AbortSignal;
}

// A generic client name: the stores should not learn which app is asking.
const USER_AGENT = "Mozilla/5.0 (compatible; PriceCheck/1.0)";
const DEFAULT_TIMEOUT_MS = 15_000;
const RETRY_DELAY_MS = 300;

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** What a refusal page says, so "blocked" tells the owner who blocked and why. */
async function describeRefusal(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const title = /<title[^>]*>([^<]{1,80})/i.exec(text)?.[1]?.trim();
    return title ?? text.replace(/\s+/g, " ").trim().slice(0, 80);
  } catch {
    return "";
  }
}

/**
 * GET or POST JSON to a store and return the parsed body. Every failure is a
 * `StoreError`, so callers can tell "no results" apart from "request failed".
 */
export async function fetchJson(
  store: StoreId,
  url: string,
  init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string } = {},
  options: HttpOptions = {},
): Promise<{ body: unknown; headers: Headers }> {
  const doFetch = options.fetch ?? fetch;
  const retries = options.retries ?? 1;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let lastError: StoreError | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (options.signal?.aborted) {
      throw new StoreError("unavailable", store, "Request was cancelled");
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

    let response: Response;
    try {
      response = await doFetch(url, {
        method: init.method ?? "GET",
        headers: { "user-agent": USER_AGENT, accept: "application/json", ...init.headers },
        body: init.body,
        signal,
        cache: "no-store",
      });
    } catch (cause) {
      lastError = new StoreError("unavailable", store, `${store} request failed`, { cause });
      if (options.signal?.aborted) throw lastError;
      if (attempt < retries) await wait(RETRY_DELAY_MS, options.signal);
      continue;
    }

    if (response.status === 403 || response.status === 429) {
      const detail = await describeRefusal(response);
      throw new StoreError(
        "blocked",
        store,
        `${store} refused the request (${response.status})${detail ? `: ${detail}` : ""}`,
      );
    }
    if (response.status >= 500) {
      lastError = new StoreError("unavailable", store, `${store} answered ${response.status}`);
      if (attempt < retries) await wait(RETRY_DELAY_MS, options.signal);
      continue;
    }
    // VTEX answers a search with 206 (partial content). Both mean "here is the data".
    if (response.status !== 200 && response.status !== 201 && response.status !== 206) {
      throw new StoreError("bad-response", store, `${store} answered ${response.status}`);
    }

    const text = await response.text();
    if (text.trimStart().startsWith("<")) {
      // A maintenance page or a bot wall served with a 200.
      throw new StoreError("blocked", store, `${store} answered with a web page instead of JSON`);
    }
    try {
      return { body: JSON.parse(text) as unknown, headers: response.headers };
    } catch (cause) {
      throw new StoreError("bad-response", store, `${store} answered with invalid JSON`, { cause });
    }
  }

  throw lastError ?? new StoreError("unavailable", store, `${store} request failed`);
}
