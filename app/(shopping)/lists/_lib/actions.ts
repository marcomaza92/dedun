"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  cleanName,
  isId,
  isVersion,
  LIST_NAME_MAX,
  parseItemFields,
  PERSON_NAME_MAX,
} from "./fields";
import { today } from "./format";
import type {
  History,
  ImportResult,
  ItemFields,
  ListDetail,
  RemoveItemResult,
  RenameResult,
  SaveItemResult,
  PurchaseImport,
  Store,
} from "./model";
import { isPurchaseDate, isStore, parsePurchaseImport } from "./purchase";
import * as repository from "./repository";

// Server actions can be called with anything, so every argument is checked.
// Who the user is comes from the session cookie; row-level security does the rest.

const MAX_IMPORT_ROWS = 500;

async function signedInClient(): Promise<SupabaseClient | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

/** Runs `work` as the signed-in user; any problem becomes `fallback`. */
async function run<T>(fallback: T, work: (db: SupabaseClient) => Promise<T>): Promise<T> {
  try {
    const db = await signedInClient();
    return db ? await work(db) : fallback;
  } catch (error) {
    console.error("lists action failed", error);
    return fallback;
  }
}

/** Throws on failure, so the screen keeps what it has and reports an error. */
export async function fetchHistory(): Promise<History> {
  const db = await signedInClient();
  if (!db) throw new Error("Not signed in");
  return repository.loadHistory(db);
}

export async function fetchList(listId: string): Promise<ListDetail | null> {
  const db = await signedInClient();
  if (!db) throw new Error("Not signed in");
  return isId(listId) ? repository.loadList(db, listId) : null;
}

export async function createList(): Promise<string | null> {
  return run<string | null>(null, (db) => repository.createList(db, "Lista nueva"));
}

export async function renameList(
  listId: string,
  version: number,
  name: string,
): Promise<RenameResult> {
  const failed: RenameResult = { status: "failed" };
  const cleaned = cleanName(name, LIST_NAME_MAX);
  if (!isId(listId) || !isVersion(version) || !cleaned) return failed;
  return run(failed, (db) => repository.renameList(db, listId, version, cleaned));
}

export async function deleteList(listId: string): Promise<boolean> {
  if (!isId(listId)) return false;
  return run(false, (db) => repository.deleteList(db, listId));
}

export async function recordPurchase(
  listId: string,
  date: string,
  store: Store | null,
): Promise<boolean> {
  if (!isId(listId) || !isPurchaseDate(date, today()) || !isStore(store)) return false;
  return run(false, (db) => repository.recordPurchase(db, listId, date, store));
}

/** One session per call, which keeps each request small and safe to retry. */
export async function importPurchase(session: PurchaseImport): Promise<ImportResult> {
  const parsed = parsePurchaseImport(session, today());
  if (!parsed) return "failed";
  return run<ImportResult>("failed", (db) => repository.importPurchase(db, parsed));
}

export async function fetchImportedKeys(): Promise<string[]> {
  const db = await signedInClient();
  if (!db) throw new Error("Not signed in");
  return repository.loadImportedKeys(db);
}

export async function addItem(listId: string, fields: ItemFields): Promise<SaveItemResult> {
  const failed: SaveItemResult = { status: "failed" };
  const parsed = parseItemFields(fields);
  if (!isId(listId) || !parsed) return failed;
  return run(failed, (db) => repository.addItem(db, listId, parsed));
}

export async function updateItem(
  itemId: string,
  version: number,
  fields: ItemFields,
): Promise<SaveItemResult> {
  const failed: SaveItemResult = { status: "failed" };
  const parsed = parseItemFields(fields);
  if (!isId(itemId) || !isVersion(version) || !parsed) return failed;
  return run(failed, (db) => repository.updateItem(db, itemId, version, parsed));
}

export async function removeItem(itemId: string, version: number): Promise<RemoveItemResult> {
  const failed: RemoveItemResult = { status: "failed" };
  if (!isId(itemId) || !isVersion(version)) return failed;
  return run(failed, (db) => repository.removeItem(db, itemId, version));
}

export async function addPerson(name: string): Promise<"saved" | "duplicate" | "failed"> {
  const cleaned = cleanName(name, PERSON_NAME_MAX);
  if (!cleaned) return "failed";
  return run<"saved" | "duplicate" | "failed">("failed", (db) =>
    repository.addPerson(db, cleaned),
  );
}

export async function removePerson(personId: string): Promise<boolean> {
  if (!isId(personId)) return false;
  return run(false, (db) => repository.removePerson(db, personId));
}

export async function importItems(
  listId: string,
  rows: repository.ImportRow[],
): Promise<boolean> {
  if (!isId(listId) || !Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS) {
    return false;
  }
  const parsed: repository.ImportRow[] = [];
  for (const row of rows) {
    const fields = parseItemFields({ ...row, measureId: null, split: {} });
    if (!fields || typeof row.split !== "object" || row.split === null) return false;
    const split: Record<string, number> = {};
    for (const [person, quantity] of Object.entries(row.split)) {
      const name = cleanName(person, PERSON_NAME_MAX);
      if (!name || typeof quantity !== "number" || !Number.isFinite(quantity)) return false;
      if (quantity > 0) split[name] = quantity;
    }
    parsed.push({ ...fields, split });
  }
  return run(false, (db) => repository.importItems(db, listId, parsed));
}
