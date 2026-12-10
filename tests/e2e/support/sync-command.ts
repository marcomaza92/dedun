import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FAKE_SUPABASE_URL, FAKE_SYNC_TOKEN } from "./fake-supabase-url";

/**
 * Runs `pnpm sync:prices` with nothing but `DEDUN_URL` and `SYNC_TOKEN`, as on a
 * fresh clone. The two other variables only point Dino at the stand-in.
 */
export function runCommand(url: string, token = FAKE_SYNC_TOKEN) {
  const redirect = pathToFileURL(path.resolve("tests/e2e/support/redirect-stores.mjs")).href;
  return new Promise<{ code: number; output: string }>((resolve) => {
    execFile(
      "pnpm",
      ["--silent", "sync:prices"],
      {
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          DEDUN_URL: url,
          SYNC_TOKEN: token,
          FAKE_STORES_URL: FAKE_SUPABASE_URL,
          NODE_OPTIONS: `--import ${redirect}`,
        },
        timeout: 60_000,
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
        resolve({ code, output: stdout + stderr });
      },
    );
  });
}

/**
 * The queue is built from every user's lists, including those of tests running
 * at the same time. This passes the command's requests on to the app, keeping
 * only this test's entries in the queue.
 */
export async function sync(baseURL: string, mine: string[]) {
  const proxy = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const response = await fetch(new URL(req.url!, baseURL), {
      method: req.method,
      headers: {
        authorization: req.headers.authorization ?? "",
        "content-type": req.headers["content-type"] ?? "application/json",
      },
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      redirect: "manual",
    });
    let body = await response.text();
    if (req.url === "/api/sync/queue" && response.ok) {
      const queue = JSON.parse(body) as Record<string, string[]>;
      for (const key of ["names", "barcodes"]) {
        queue[key] = queue[key].filter((term) => mine.some((word) => term.includes(word)));
      }
      body = JSON.stringify(queue);
    }
    res.writeHead(response.status, { "content-type": "application/json" }).end(body);
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    return await runCommand(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
  } finally {
    proxy.close();
  }
}
