import { useMemo, useSyncExternalStore } from "react";
import { parseArchive } from "./archive";
import { today } from "./format";
import type { PurchaseImport } from "./model";

const STORAGE_KEY = "dedun:grocery-sessions";

/**
 * What the old calculator left in this browser. "Not read yet" and "cannot be
 * read" are kept apart from "nothing there".
 */
export type SavedSessions = PurchaseImport[] | "loading" | "error";

/** `null` means nothing is stored; `false` means storage cannot be read. */
const readRaw = (): string | null | false => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // The browser can block storage altogether.
    return false;
  }
};

const subscribe = (listener: () => void) => {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
};

export function useSavedSessions(): SavedSessions {
  const raw = useSyncExternalStore<string | null | false | undefined>(
    subscribe,
    readRaw,
    () => undefined,
  );
  return useMemo(() => {
    if (raw === undefined) return "loading";
    if (raw === false) return "error";
    if (raw === null) return [];
    return parseArchive(raw, today()) ?? "error";
  }, [raw]);
}
