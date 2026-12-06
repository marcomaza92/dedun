import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FetchLike } from "@/lib/stores/http";

export function fixture<T = unknown>(name: string): T {
  const path = fileURLToPath(new URL(`../../fixtures/stores/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/**
 * A fetch that answers from `respond` and remembers every request, so tests
 * can assert on what would have been sent to the stores.
 */
export function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn: FetchLike = async (input, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : undefined,
    };
    calls.push(call);
    return respond(call);
  };
  return { fetch: fn, calls };
}

/** Build a VTEX segment token the way the sessions API does. */
export function segmentToken(overrides: { zip?: string; coordinates?: string; regionId?: string } = {}) {
  const regionId = overrides.regionId ?? "REGION";
  const facets =
    `zip-code=${overrides.zip ?? "5000"};country=ARG;` +
    `coordinates=${overrides.coordinates ?? "-64.19289538020145,-31.40727723743389"};`;
  return Buffer.from(JSON.stringify({ regionId, facets })).toString("base64");
}
