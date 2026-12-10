/**
 * The list tables of the Supabase stand-in: just enough of PostgREST for the
 * list screens. Every user has their own rows. Like the real database it bumps
 * `version` on each update, cascades deletes and unlinks purchases from a
 * deleted list. It does NOT reproduce
 * row-level security: `supabase/tests/rls_lists.sql` covers that.
 */
import { randomUUID } from "node:crypto";

const MEASURES = [
  ["Unidad", 1],
  ["Docena", 12],
  ["Maple", 30],
  ["Paquete", null],
  ["Botella", null],
  ["Pack", null],
].map(([name, amount], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  name,
  kind: amount ? "fixed" : "container",
  amount,
  base_unit: amount ? "unit" : null,
  created_at: `2026-01-01T00:00:0${index}Z`,
}));

export const emptyTables = () => ({
  lists: [],
  list_items: [],
  allocations: [],
  item_matches: [],
  aliases: [],
  people: [],
  measures: [...MEASURES],
  purchases: [],
  purchase_lines: [],
  favorites: [],
  product_events: [],
  season_rules: [],
  cart_lines: [],
});

export const LIST_TABLES = Object.keys(emptyTables());

let clock = 0;
// Strictly increasing, so "oldest first" is stable.
const now = () => new Date(Date.now() + clock++).toISOString();

const DEFAULTS = {
  purchase_lines: () => ({ measure_id: null }),
  lists: () => ({ status: "active", version: 1 }),
  list_items: () => ({
    category: null,
    quantity: 1,
    unit_price: null,
    measure_id: null,
    match_status: "needs_choice",
    version: 1,
  }),
};

/** The related rows PostgREST would embed. */
function embed(tables, table, row) {
  const of = (child, key) => tables[child].filter((other) => other[key] === row.id);
  if (table === "lists") {
    return { ...row, list_items: of("list_items", "list_id").map((i) => embed(tables, "list_items", i)) };
  }
  if (table === "list_items") {
    return {
      ...row,
      allocations: of("allocations", "item_id"),
      item_matches: of("item_matches", "item_id"),
    };
  }
  if (table === "purchases") return { ...row, purchase_lines: of("purchase_lines", "purchase_id") };
  return row;
}

export function matches(row, params) {
  for (const [column, filter] of params) {
    if (["select", "order", "columns", "limit", "offset", "on_conflict"].includes(column)) continue;
    // Options for embedded rows (`price_snapshots.order`).
    if (column.includes(".")) continue;
    if (filter.startsWith("eq.")) {
      if (String(row[column]) !== filter.slice(3)) return false;
    } else if (filter.startsWith("gte.")) {
      // Only used on timestamps, which compare by instant.
      if (!(Date.parse(row[column]) >= Date.parse(filter.slice(4)))) return false;
    } else if (filter === "is.null") {
      if (row[column] != null) return false;
    } else if (filter.startsWith("in.(")) {
      const values = filter.slice(4, -1).split(",").map((v) => v.replaceAll('"', ""));
      if (!values.includes(String(row[column]))) return false;
    } else {
      throw new Error(`unsupported filter ${column}=${filter}`);
    }
  }
  return true;
}

function remove(tables, table, doomed) {
  const ids = new Set(doomed.map((row) => row.id));
  tables[table] = tables[table].filter((row) => !ids.has(row.id));
  const cascade = (child, key) =>
    remove(
      tables,
      child,
      tables[child].filter((row) => ids.has(row[key])),
    );
  if (ids.size === 0) return;
  if (table === "lists") {
    cascade("list_items", "list_id");
    cascade("cart_lines", "list_id");
    // `on delete set null`: a purchase outlives the list it came from.
    for (const purchase of tables.purchases) {
      if (ids.has(purchase.source_list_id)) purchase.source_list_id = null;
    }
  }
  if (table === "list_items") {
    cascade("allocations", "item_id");
    cascade("item_matches", "item_id");
    cascade("cart_lines", "item_id");
  }
  if (table === "people") cascade("allocations", "person_id");
}

export async function listTable(req, res, url, table, user, { send, readJson }) {
  const { tables } = user;
  const single = req.headers.accept?.includes("vnd.pgrst.object");
  const reply = (rows, status = 200) => {
    const body = rows.map((row) => embed(tables, table, row));
    if (!single) return send(res, status, body);
    return body.length === 1
      ? send(res, status, body[0])
      : send(res, 406, { code: "PGRST116", message: "not exactly one row" });
  };
  const selected = () => tables[table].filter((row) => matches(row, url.searchParams));

  if (req.method === "GET") {
    if (user.fail.listsRead) return send(res, 500, { message: "forced read failure" });
    return reply(selected());
  }

  const body = req.method === "DELETE" ? undefined : await readJson(req);
  if (user.fail.listsWrite) return send(res, 500, { message: "forced write failure" });

  if (req.method === "POST") {
    const rows = [body].flat().map((values) => ({
      id: randomUUID(),
      ...DEFAULTS[table]?.(),
      ...values,
      created_at: now(),
      updated_at: now(),
    }));
    if (
      table === "people" &&
      rows.some((row) =>
        tables.people.some((p) => p.name.toLowerCase() === row.name.toLowerCase()),
      )
    ) {
      return send(res, 409, { code: "23505", message: "duplicate key" });
    }
    tables[table].push(...rows);
    return reply(rows, 201);
  }
  if (req.method === "PATCH") {
    const rows = selected();
    for (const row of rows) {
      Object.assign(row, body, { updated_at: now() });
      if (row.version) row.version += 1;
    }
    return reply(rows);
  }
  if (req.method === "DELETE") {
    const rows = selected();
    const gone = rows.map((row) => embed(tables, table, row));
    remove(tables, table, rows);
    return send(res, 200, gone);
  }
  return send(res, 405, { message: "not supported" });
}

/** The `create_purchase` database function. */
export async function createPurchase(req, res, user, { send, readJson }) {
  const body = await readJson(req);
  if (user.fail.listsWrite) return send(res, 500, { message: "forced write failure" });
  const { tables } = user;
  const key = body.p_import_key;
  if (key && tables.purchases.some((purchase) => purchase.import_key === key)) {
    return send(res, 409, { code: "23505", message: "duplicate key" });
  }
  const id = randomUUID();
  tables.purchases.push({
    id,
    name: body.p_name,
    purchased_at: body.p_purchased_at,
    store: body.p_store,
    source_list_id: body.p_source_list_id,
    import_key: key,
    created_at: now(),
  });
  // The trigger on `purchases`: recording a list empties its cart.
  tables.cart_lines = tables.cart_lines.filter((line) => line.list_id !== body.p_source_list_id);
  tables.purchase_lines.push(
    ...body.p_lines.map((line) => ({
      id: randomUUID(),
      purchase_id: id,
      ...DEFAULTS.purchase_lines(),
      ...line,
    })),
  );
  return send(res, 200, id);
}
