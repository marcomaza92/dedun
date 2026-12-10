/**
 * An in-memory stand-in for the parts of Supabase the app uses: auth, the
 * `profiles` table, the `avatars` bucket, the list tables (`fake-lists.mjs`) and
 * the shared catalog (`fake-catalog.mjs`). It also plays the two stores
 * (`fake-stores.mjs`). The app's server talks to it,
 * so signed-in flows run without a real account and without touching real data.
 *
 * It does NOT reproduce row-level security. `supabase/tests/rls_accounts.sql`
 * covers that against the real database.
 *
 * Tests drive it through `/__fake/users`. Every test makes its own user, so
 * tests can run in parallel.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  ageSnapshots,
  CATALOG_TABLES,
  catalogProducts,
  catalogTable,
  SERVICE_KEY,
} from "./fake-catalog.mjs";
import { createPurchase, emptyTables, LIST_TABLES, listTable, matches } from "./fake-lists.mjs";
import { outageStatus, setOutage, stock, storeResponse } from "./fake-stores.mjs";
import { dinoSyncQueue, scannedBarcodes, syncedLookups } from "./fake-synced.mjs";

const port = Number(process.argv[2]);
/** user id → everything known about that user */
const users = new Map();

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function createUser({ name = null, email, theme = "system", avatarUrl = null }) {
  const id = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 24;
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, exp: expiresAt, role: "authenticated" })}.fake`;
  const authUser = {
    id,
    aud: "authenticated",
    role: "authenticated",
    email: email ?? `${id}@example.test`,
    app_metadata: { provider: "google" },
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  users.set(id, {
    token,
    authUser,
    signedOut: false,
    profile: { id, name, theme, avatar_url: avatarUrl, avatar_path: null },
    files: new Map(),
    tables: emptyTables(),
    fail: {},
    holdProfileRead: false,
    waiting: [],
  });
  const session = {
    access_token: token,
    refresh_token: randomUUID(),
    token_type: "bearer",
    expires_in: 60 * 60 * 24,
    expires_at: expiresAt,
    user: authUser,
  };
  return { id, email: authUser.email, cookieValue: `base64-${encode(session)}` };
}

function send(res, status, body) {
  if (body === undefined) return res.writeHead(status).end();
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const readJson = async (req) => JSON.parse((await readBody(req)).toString() || "{}");

function signedInUser(req) {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  return [...users.values()].find((user) => user.token === token && !user.signedOut);
}

async function control(req, res, id) {
  if (!id && req.method === "POST") return send(res, 201, createUser(await readJson(req)));
  const user = users.get(id);
  if (!user) return send(res, 404, { message: "no such user" });
  if (req.method === "PATCH") {
    const { fail, holdProfileRead, signedOut } = await readJson(req);
    if (fail) user.fail = fail;
    if (signedOut !== undefined) user.signedOut = signedOut;
    if (holdProfileRead !== undefined) {
      user.holdProfileRead = holdProfileRead;
      if (!holdProfileRead) user.waiting.splice(0).forEach((resume) => resume());
    }
  }
  return send(res, 200, {
    profile: user.profile,
    files: [...user.files.keys()],
    signedOut: user.signedOut,
  });
}

async function profiles(req, res, url) {
  const user = signedInUser(req);
  if (!user) return send(res, 401, { message: "JWT invalid" });
  const own = url.searchParams.get("id") === `eq.${user.profile.id}`;
  const single = req.headers.accept?.includes("vnd.pgrst.object");

  if (req.method === "GET") {
    if (user.holdProfileRead) await new Promise((resume) => user.waiting.push(resume));
    if (user.fail.profileRead) return send(res, 500, { message: "forced read failure" });
    const columns = url.searchParams.get("select").split(",");
    const row = Object.fromEntries(columns.map((column) => [column, user.profile[column]]));
    return send(res, 200, single ? row : [row]);
  }
  if (req.method === "PATCH") {
    const changes = await readJson(req);
    if (user.fail.profileWrite) return send(res, 500, { message: "forced write failure" });
    if (!own) return send(res, 200, []);
    Object.assign(user.profile, changes);
    return send(res, 200, [{ id: user.profile.id }]);
  }
  return send(res, 405, { message: "not supported" });
}

async function storage(req, res, path) {
  // A signed URL is opened by the browser, with no Authorization header.
  if (req.method === "GET" && path.startsWith("object/sign/avatars/")) {
    const key = path.slice("object/sign/avatars/".length);
    const file = users.get(key.split("/")[0])?.files.get(key);
    if (!file) return send(res, 404, { message: "not found" });
    return res.writeHead(200, { "content-type": file.type }).end(file.bytes);
  }

  const user = signedInUser(req);
  if (!user) return send(res, 401, { message: "JWT invalid" });
  const ownFolder = `${user.profile.id}/`;

  if (req.method === "POST" && path.startsWith("object/sign/avatars/")) {
    const key = path.slice("object/sign/avatars/".length);
    if (!user.files.has(key)) return send(res, 404, { message: "not found" });
    return send(res, 200, { signedURL: `/object/sign/avatars/${key}?token=fake` });
  }
  if (req.method === "POST" && path.startsWith("object/avatars/")) {
    const key = path.slice("object/avatars/".length);
    const bytes = await readBody(req);
    if (user.fail.upload) return send(res, 500, { message: "forced upload failure" });
    if (!key.startsWith(ownFolder)) return send(res, 403, { message: "not your folder" });
    user.files.set(key, { bytes, type: req.headers["content-type"] });
    return send(res, 200, { Key: `avatars/${key}`, Id: randomUUID() });
  }
  if (req.method === "DELETE" && path === "object/avatars") {
    const { prefixes } = await readJson(req);
    for (const key of prefixes) user.files.delete(key);
    return send(res, 200, []);
  }
  return send(res, 404, { message: "not supported" });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const path = decodeURIComponent(url.pathname);

    if (path === "/health") return send(res, 200, { ok: true });
    if (path.startsWith("/__stores/")) {
      const down = outageStatus(url, path);
      if (down) return send(res, down, { message: "forced store outage" });
      return send(res, 200, storeResponse(url, path));
    }
    if (path === "/__fake/outages") {
      setOutage(await readJson(req));
      return send(res, 200, {});
    }
    if (path === "/__fake/stores") {
      stock(await readJson(req));
      return send(res, 200, {});
    }
    if (path === "/__fake/age-prices") {
      ageSnapshots(await readJson(req));
      return send(res, 200, {});
    }
    if (path === "/__fake/users") return await control(req, res);
    if (path.startsWith("/__fake/users/")) return await control(req, res, path.split("/")[3]);
    if (path === "/auth/v1/user") {
      const user = signedInUser(req);
      return user
        ? send(res, 200, user.authUser)
        : send(res, 403, { code: 403, error_code: "session_not_found", msg: "no session" });
    }
    if (path === "/auth/v1/logout") {
      const user = signedInUser(req);
      if (user) user.signedOut = true;
      return send(res, 204);
    }
    if (path === "/rest/v1/profiles") return await profiles(req, res, url);
    if (path === "/rest/v1/rpc/create_purchase") {
      const user = signedInUser(req);
      if (!user) return send(res, 401, { message: "JWT invalid" });
      return await createPurchase(req, res, user, { send, readJson });
    }
    if (path === "/rest/v1/rpc/dino_sync_queue") {
      // Server only, like the real function.
      if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) {
        return send(res, 403, { code: "42501", message: "permission denied" });
      }
      return send(res, 200, dinoSyncQueue(await readJson(req), users.values(), catalogProducts()));
    }
    const table = path.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    if (table === "synced_lookups" || table === "scanned_barcodes") {
      // Server only, like the real tables.
      if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) {
        return send(res, 403, { code: "42501", message: "permission denied" });
      }
      const handler = table === "synced_lookups" ? syncedLookups : scannedBarcodes;
      return await handler(req, res, url, { send, readJson });
    }
    if (CATALOG_TABLES.includes(table)) {
      const isService = req.headers.authorization === `Bearer ${SERVICE_KEY}`;
      if (!isService && !signedInUser(req)) return send(res, 401, { message: "JWT invalid" });
      return await catalogTable(req, res, url, table, isService, { send, readJson, matches });
    }
    if (LIST_TABLES.includes(table)) {
      const user = signedInUser(req);
      if (!user) return send(res, 401, { message: "JWT invalid" });
      return await listTable(req, res, url, table, user, { send, readJson });
    }
    if (path.startsWith("/storage/v1/")) {
      return await storage(req, res, path.slice("/storage/v1/".length));
    }
    return send(res, 404, { message: "not supported" });
  } catch (error) {
    console.error(error);
    return send(res, 500, { message: "fake server error" });
  }
}).listen(port, "127.0.0.1");
