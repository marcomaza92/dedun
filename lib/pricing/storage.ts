import type { ItemPricing, PricingStorage } from "./types";

// Results live in the browser (PTS section 4: IndexedDB holds candidates), one
// record per list and item, so a batch is saved without rewriting the list.

export function createMemoryStorage(): PricingStorage & { snapshot(listId: string): ItemPricing[] } {
  const lists = new Map<string, Map<string, ItemPricing>>();
  return {
    async load(listId) {
      return new Map(lists.get(listId));
    },
    async save(listId, results) {
      const list = lists.get(listId) ?? new Map<string, ItemPricing>();
      for (const result of results) list.set(result.itemId, result);
      lists.set(listId, list);
    },
    async clear(listId) {
      lists.delete(listId);
    },
    snapshot(listId) {
      return [...(lists.get(listId)?.values() ?? [])];
    },
  };
}

const DB_NAME = "dedun-pricing";
const STORE = "results";
const VERSION = 1;

interface Row extends ItemPricing {
  listId: string;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = db.createObjectStore(STORE, { keyPath: ["listId", "itemId"] });
      store.createIndex("listId", "listId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
  });
}

/** Throws on use when IndexedDB is missing (private mode, old browsers); the runner copes. */
export function createIndexedDbStorage(factory: IDBFactory | undefined = globalThis.indexedDB): PricingStorage {
  let db: Promise<IDBDatabase> | undefined;
  const connect = () => {
    if (!factory) return Promise.reject(new Error("IndexedDB is not available"));
    db ??= open(factory).catch((error) => {
      db = undefined; // Try again next time instead of caching the failure.
      throw error;
    });
    return db;
  };

  return {
    async load(listId) {
      const tx = (await connect()).transaction(STORE, "readonly");
      const rows = await request<Row[]>(tx.objectStore(STORE).index("listId").getAll(listId));
      return new Map(
        rows.map((row): [string, ItemPricing] => [
          row.itemId,
          { itemId: row.itemId, query: row.query, stores: row.stores },
        ]),
      );
    },
    async save(listId, results) {
      if (results.length === 0) return;
      const tx = (await connect()).transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const result of results) store.put({ ...result, listId });
      await done(tx);
    },
    async clear(listId) {
      const tx = (await connect()).transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const keys = await request(store.index("listId").getAllKeys(listId));
      for (const key of keys) store.delete(key);
      await done(tx);
    },
  };
}
