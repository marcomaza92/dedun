import type { FetchLike } from "@/lib/stores/http";
import { parseQueue, QUEUE_PATH, RESULTS_PATH } from "./protocol";
import type { SyncApi } from "./run";

// The command's side of the two sync endpoints.

const TIMEOUT_MS = 60_000;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** The token travels in a header, so only HTTPS (or this computer) will do. */
export function appOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DEDUN_URL is not an address. Example: https://your-app.vercel.app");
  }
  const local = url.protocol === "http:" && LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== "https:" && !local) throw new Error("DEDUN_URL must start with https://");
  return url.origin;
}

export function createSyncApi(options: {
  url: string;
  token: string;
  fetch?: FetchLike;
}): SyncApi {
  const origin = appOrigin(options.url);
  const doFetch = options.fetch ?? fetch;

  async function call(path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(`${origin}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${options.token}`,
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        // A redirect means this address is not the sync API (often the sign-in page).
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw new Error(`Could not reach ${origin}.`, { cause });
    }
    if (response.status === 401) {
      throw new Error("The app refused the token (401). Check SYNC_TOKEN.");
    }
    if (response.status !== 200) {
      throw new Error(`The app answered ${response.status} to ${path}. Check DEDUN_URL.`);
    }
    return response.json().catch(() => {
      throw new Error(`The app answered something unexpected to ${path}. Check DEDUN_URL.`);
    });
  }

  return {
    async queue() {
      const queue = parseQueue(await call(QUEUE_PATH));
      if (!queue) throw new Error("The app sent a queue this command does not understand.");
      return queue;
    },
    async send(results) {
      await call(RESULTS_PATH, { results });
    },
  };
}
