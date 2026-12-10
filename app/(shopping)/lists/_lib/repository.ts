import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActivity } from "@/lib/activity/record";
import { aliasName } from "@/lib/pricing/query";
import { loadCart, withCart } from "./cart";
import type {
  History,
  ImportResult,
  Item,
  ItemFields,
  ListDetail,
  NewPurchaseLine,
  PurchaseImport,
  RemoveItemResult,
  RenameResult,
  SaveItemResult,
  Store,
} from "./model";

// Every query runs as the signed-in user, so row-level security decides what
// is visible. Nothing here filters by owner: another user's id simply matches
// no rows.
//
// Concurrent edits: the database bumps `version` on every update, and each
// write below names the version it was based on. Zero rows matched means
// someone else saved first.

type ItemRow = {
  id: string;
  name: string;
  category: string | null;
  quantity: number;
  unit_price: number | null;
  measure_id: string | null;
  version: number;
  match_status: string;
  created_at: string;
  allocations: { person_id: string; quantity: number }[];
};

const ITEM_COLUMNS =
  "id, name, category, quantity, unit_price, measure_id, version, match_status, created_at, allocations(person_id, quantity)";

const toItem = (row: ItemRow): Item => ({
  id: row.id,
  name: row.name,
  category: row.category ?? "",
  quantity: Number(row.quantity),
  unitPrice: row.unit_price === null ? null : Number(row.unit_price),
  measureId: row.measure_id,
  version: row.version,
  matched: row.match_status === "matched",
  split: Object.fromEntries(
    row.allocations
      .filter((share) => Number(share.quantity) > 0)
      .map((share) => [share.person_id, Number(share.quantity)]),
  ),
});

const toColumns = (fields: ItemFields) => ({
  name: fields.name,
  category: fields.category || null,
  quantity: fields.quantity,
  unit_price: fields.unitPrice,
  measure_id: fields.measureId,
});

const byAge = (a: ItemRow, b: ItemRow) =>
  a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name, "es");

type Line = { quantity: number; unit_price: number | null };

const sum = (lines: Line[]) =>
  lines.reduce((total, line) => total + Number(line.quantity) * Number(line.unit_price ?? 0), 0);

// ─── Reading ─────────────────────────────────────────────────────────────────

export async function loadHistory(db: SupabaseClient): Promise<History> {
  const [lists, purchases] = await Promise.all([
    db
      .from("lists")
      .select("id, name, updated_at, list_items(quantity, unit_price, updated_at)")
      .eq("status", "active"),
    db
      .from("purchases")
      .select("id, source_list_id, name, purchased_at, purchase_lines(quantity, unit_price)")
      .order("purchased_at", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  if (lists.error) throw new Error(lists.error.message);
  if (purchases.error) throw new Error(purchases.error.message);

  type ListRow = {
    id: string;
    name: string;
    updated_at: string;
    list_items: (Line & { updated_at: string })[];
  };
  type PurchaseRow = {
    id: string;
    source_list_id: string | null;
    purchased_at: string;
    name: string | null;
    purchase_lines: Line[];
  };

  return {
    active: (lists.data as unknown as ListRow[])
      .map((list) => ({
        id: list.id,
        name: list.name,
        itemCount: list.list_items.length,
        total: sum(list.list_items),
        // Editing a product does not touch the list row, so look at both.
        editedAt: new Date(
          Math.max(
            Date.parse(list.updated_at),
            ...list.list_items.map((item) => Date.parse(item.updated_at)),
          ),
        ).toISOString(),
      }))
      .sort((a, b) => b.editedAt.localeCompare(a.editedAt)),
    purchases: (purchases.data as unknown as PurchaseRow[]).map((purchase) => ({
      id: purchase.id,
      listId: purchase.source_list_id,
      name: purchase.name,
      purchasedAt: purchase.purchased_at,
      total: sum(purchase.purchase_lines),
    })),
  };
}

/** `null` when there is no such list, or it belongs to someone else. */
export async function loadList(db: SupabaseClient, listId: string): Promise<ListDetail | null> {
  const [list, people, measures, cart] = await Promise.all([
    db
      .from("lists")
      .select(`id, name, version, list_items(${ITEM_COLUMNS})`)
      .eq("id", listId)
      .maybeSingle(),
    db.from("people").select("id, name").order("created_at"),
    db.from("measures").select("id, name").order("created_at"),
    loadCart(db, listId),
  ]);
  if (list.error) throw new Error(list.error.message);
  if (people.error) throw new Error(people.error.message);
  if (measures.error) throw new Error(measures.error.message);
  if (!list.data) return null;

  const row = list.data as unknown as {
    id: string;
    name: string;
    version: number;
    list_items: ItemRow[];
  };
  return {
    list: {
      id: row.id,
      name: row.name,
      version: row.version,
      items: [...row.list_items].sort(byAge).map(toItem),
    },
    people: people.data,
    measures: measures.data,
    cart,
  };
}

async function loadItem(db: SupabaseClient, itemId: string): Promise<Item | null> {
  const { data, error } = await db
    .from("list_items")
    .select(ITEM_COLUMNS)
    .eq("id", itemId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toItem(data as unknown as ItemRow) : null;
}

// ─── Lists ───────────────────────────────────────────────────────────────────

export async function createList(db: SupabaseClient, name: string): Promise<string> {
  const { data, error } = await db.from("lists").insert({ name }).select("id").single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

export async function renameList(
  db: SupabaseClient,
  listId: string,
  version: number,
  name: string,
): Promise<RenameResult> {
  const update = await db
    .from("lists")
    .update({ name })
    .eq("id", listId)
    .eq("version", version)
    .select("name, version");
  if (update.error) return { status: "failed" };
  const saved = update.data[0] as { name: string; version: number } | undefined;
  // Fields are picked one by one: a list row has its own `status` column.
  if (saved) return { status: "saved", name: saved.name, version: saved.version };

  const current = await db.from("lists").select("name, version").eq("id", listId).maybeSingle();
  if (current.error || !current.data) return { status: "failed" };
  const theirs = current.data as { name: string; version: number };
  return { status: "conflict", name: theirs.name, version: theirs.version };
}

export async function deleteList(db: SupabaseClient, listId: string): Promise<boolean> {
  const { data, error } = await db.from("lists").delete().eq("id", listId).select("id");
  return !error && data.length > 0;
}

// ─── Purchases ───────────────────────────────────────────────────────────────

type NewPurchase = {
  name: string;
  date: string;
  store: Store | null;
  sourceListId: string | null;
  importKey: string | null;
  lines: (NewPurchaseLine & { productId: string | null; measureId: string | null })[];
};

/** One database call, so a purchase is never saved with some of its lines. */
async function createPurchase(db: SupabaseClient, purchase: NewPurchase): Promise<ImportResult> {
  const { error } = await db.rpc("create_purchase", {
    p_name: purchase.name,
    p_purchased_at: purchase.date,
    p_store: purchase.store,
    p_source_list_id: purchase.sourceListId,
    p_import_key: purchase.importKey,
    p_lines: purchase.lines.map((line) => ({
      product_id: line.productId,
      name: line.name,
      category: line.category || null,
      quantity: line.quantity,
      unit_price: line.unitPrice,
      measure_id: line.measureId,
    })),
  });
  if (!error) return "imported";
  // The only unique value a caller controls is the import key.
  if (error.code === "23505") return "duplicate";
  console.error("could not save the purchase", error.message);
  return "failed";
}

/**
 * Copies the list, with the prices it has right now, into a purchase. What was
 * scanned into the cart is saved as it was in the cart. The list is left as it
 * is and can keep changing; the database empties the cart.
 */
export async function recordPurchase(
  db: SupabaseClient,
  listId: string,
  date: string,
  store: Store | null,
): Promise<boolean> {
  const [{ data, error }, cart] = await Promise.all([
    db
      .from("lists")
      .select(
        "name, list_items(id, name, category, quantity, unit_price, measure_id, item_matches(store, product_id))",
      )
      .eq("id", listId)
      .maybeSingle(),
    loadCart(db, listId),
  ]);
  if (error || !data) return false;

  const list = data as unknown as {
    name: string;
    list_items: {
      id: string;
      name: string;
      category: string | null;
      quantity: number;
      unit_price: number | null;
      measure_id: string | null;
      item_matches: { store: Store; product_id: string }[];
    }[];
  };

  const scanned = await productsByBarcode(
    db,
    cart.flatMap((line) => (line.barcode ? [line.barcode] : [])),
  );
  const items = list.list_items.map((row) => ({
    ...row,
    quantity: Number(row.quantity),
    unitPrice: row.unit_price === null ? null : Number(row.unit_price),
  }));
  const lines = withCart(items, cart).map(({ item, line, name, quantity, unitPrice }) => ({
    name,
    category: item?.category ?? "",
    quantity,
    unitPrice,
    measureId: item?.measure_id ?? null,
    // The product actually scanned says more than the one chosen beforehand.
    productId:
      (line?.barcode ? scanned.get(line.barcode) : undefined) ??
      item?.item_matches.find((match) => match.store === store)?.product_id ??
      null,
  }));
  if (lines.length === 0) return false;
  const result = await createPurchase(db, {
    name: list.name,
    date,
    store,
    sourceListId: listId,
    importKey: null,
    lines,
  });
  if (result !== "imported") return false;
  await recordActivity(
    db,
    "purchased",
    lines.map((line) => line.productId),
    // Noon in Córdoba, so the event stays on the day of the purchase.
    `${date}T12:00:00-03:00`,
  );
  return true;
}

/** Barcode → catalog product. Barcodes the catalog does not know are left out. */
async function productsByBarcode(
  db: SupabaseClient,
  barcodes: string[],
): Promise<Map<string, string>> {
  if (barcodes.length === 0) return new Map();
  const { data, error } = await db.from("products").select("id, barcode").in("barcode", barcodes);
  if (error) throw new Error(error.message);
  return new Map((data as { id: string; barcode: string }[]).map((row) => [row.barcode, row.id]));
}

export function importPurchase(db: SupabaseClient, session: PurchaseImport): Promise<ImportResult> {
  return createPurchase(db, {
    name: session.name,
    date: session.date,
    store: null,
    sourceListId: null,
    importKey: session.key,
    lines: session.lines.map((line) => ({ ...line, productId: null, measureId: null })),
  });
}

/** Which archived sessions are already in the history. */
export async function loadImportedKeys(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db.from("purchases").select("import_key");
  if (error) throw new Error(error.message);
  return (data as { import_key: string | null }[])
    .map((row) => row.import_key)
    .filter((key) => key !== null);
}

// ─── Products ────────────────────────────────────────────────────────────────

/** Replaces who gets what. Allocations have no version: the product's guards them. */
async function writeSplit(
  db: SupabaseClient,
  itemId: string,
  split: Record<string, number>,
): Promise<boolean> {
  const cleared = await db.from("allocations").delete().eq("item_id", itemId);
  if (cleared.error) return false;
  const rows = Object.entries(split).map(([person_id, quantity]) => ({
    item_id: itemId,
    person_id,
    quantity,
  }));
  if (rows.length === 0) return true;
  const { error } = await db.from("allocations").insert(rows);
  return !error;
}

export async function addItem(
  db: SupabaseClient,
  listId: string,
  fields: ItemFields,
): Promise<SaveItemResult> {
  const { data, error } = await db
    .from("list_items")
    .insert({ list_id: listId, ...toColumns(fields) })
    .select("id, version")
    .single();
  if (error) return { status: "failed" };
  const { id, version } = data as { id: string; version: number };
  if (Object.keys(fields.split).length > 0 && !(await writeSplit(db, id, fields.split))) {
    // Take the half-saved product back, so retrying does not add it twice.
    await db.from("list_items").delete().eq("id", id);
    return { status: "failed" };
  }
  return { status: "saved", item: { id, version, ...fields } };
}

/** Saves a product only if nobody has saved it since `version` was read. */
export async function updateItem(
  db: SupabaseClient,
  itemId: string,
  version: number,
  fields: ItemFields,
): Promise<SaveItemResult> {
  const before = await db
    .from("list_items")
    .select("name, measure_id, unit_price")
    .eq("id", itemId)
    .eq("version", version)
    .maybeSingle();
  if (before.error) return { status: "failed" };
  // No row means someone else saved first: the update below finds that too.
  const old = before.data as Pick<ItemRow, "name" | "measure_id" | "unit_price"> | null;
  // Another name or measure is another product, to be chosen again.
  const renamed =
    old !== null &&
    (aliasName(old.name) !== aliasName(fields.name) || old.measure_id !== fields.measureId);
  // A price typed by hand says nothing about what either store charges.
  const repriced =
    old !== null &&
    (old.unit_price === null ? null : Number(old.unit_price)) !== fields.unitPrice;

  const update = await db
    .from("list_items")
    .update({ ...toColumns(fields), ...(renamed && { match_status: "needs_choice" }) })
    .eq("id", itemId)
    .eq("version", version)
    .select("id, version");
  if (update.error) return { status: "failed" };

  const saved = update.data[0] as { id: string; version: number } | undefined;
  if (!saved) return { status: "conflict", current: await loadItem(db, itemId) };

  if (renamed || repriced) {
    const forgotten = await db.from("item_matches").delete().eq("item_id", itemId);
    if (forgotten.error) return { status: "failed", version: saved.version };
  }

  if (!(await writeSplit(db, itemId, fields.split))) {
    return { status: "failed", version: saved.version };
  }
  return { status: "saved", item: { ...fields, id: itemId, version: saved.version } };
}

export async function removeItem(
  db: SupabaseClient,
  itemId: string,
  version: number,
): Promise<RemoveItemResult> {
  const removal = await db
    .from("list_items")
    .delete()
    .eq("id", itemId)
    .eq("version", version)
    .select("id");
  if (removal.error) return { status: "failed" };
  if (removal.data.length > 0) return { status: "removed" };

  const current = await loadItem(db, itemId);
  // Already gone is what the user wanted.
  return current ? { status: "conflict", current } : { status: "removed" };
}

// ─── People ──────────────────────────────────────────────────────────────────

export async function addPerson(
  db: SupabaseClient,
  name: string,
): Promise<"saved" | "duplicate" | "failed"> {
  const { error } = await db.from("people").insert({ name });
  if (!error) return "saved";
  return error.code === "23505" ? "duplicate" : "failed";
}

export async function removePerson(db: SupabaseClient, personId: string): Promise<boolean> {
  const { error } = await db.from("people").delete().eq("id", personId);
  return !error;
}

// ─── CSV import ──────────────────────────────────────────────────────────────

export type ImportRow = Omit<ItemFields, "measureId" | "split"> & {
  /** Person name → quantity. */
  split: Record<string, number>;
};

/** Appends the rows to the list, creating any person the file mentions. */
export async function importItems(
  db: SupabaseClient,
  listId: string,
  rows: ImportRow[],
): Promise<boolean> {
  const people = await db.from("people").select("id, name");
  if (people.error) return false;
  const ids = new Map(
    (people.data as { id: string; name: string }[]).map((p) => [p.name.toLowerCase(), p.id]),
  );

  const missing = new Map<string, { id: string; name: string }>();
  for (const name of rows.flatMap((row) => Object.keys(row.split))) {
    const key = name.toLowerCase();
    if (!ids.has(key) && !missing.has(key)) missing.set(key, { id: crypto.randomUUID(), name });
  }
  if (missing.size > 0) {
    const { error } = await db.from("people").insert([...missing.values()]);
    if (error) return false;
    for (const [key, person] of missing) ids.set(key, person.id);
  }

  const items = rows.map((row) => ({ id: crypto.randomUUID(), row }));
  const inserted = await db.from("list_items").insert(
    items.map(({ id, row }) => ({
      id,
      list_id: listId,
      ...toColumns({ ...row, measureId: null, split: {} }),
    })),
  );
  if (inserted.error) return false;

  const shares = items.flatMap(({ id, row }) =>
    Object.entries(row.split).map(([name, quantity]) => ({
      item_id: id,
      person_id: ids.get(name.toLowerCase())!,
      quantity,
    })),
  );
  if (shares.length === 0) return true;
  const { error } = await db.from("allocations").insert(shares);
  if (!error) return true;
  // All or nothing, so importing the file again does not duplicate products.
  await db
    .from("list_items")
    .delete()
    .in(
      "id",
      items.map((item) => item.id),
    );
  return false;
}
