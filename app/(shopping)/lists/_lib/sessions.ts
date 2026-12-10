import { useSyncExternalStore } from "react";
import type { GroceryRow, GrocerySession, Person } from "./types";

const STORAGE_KEY = "dedun:grocery-sessions";
const NO_SESSIONS: GrocerySession[] = [];

/**
 * The saved history as the page sees it. "Not read yet" and "cannot be read"
 * are kept apart from an empty list so neither shows the empty state.
 */
export type SessionHistory = GrocerySession[] | "loading" | "error";

// ─── Validation ──────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toText = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

const toPerson = (value: unknown): Person | null =>
  isRecord(value) && typeof value.id === "string"
    ? { id: value.id, name: toText(value.name) }
    : null;

const toRow = (value: unknown): GroceryRow | null => {
  if (!isRecord(value)) return null;
  const distribution = isRecord(value.distribution) ? value.distribution : {};
  return {
    id: toText(value.id) || crypto.randomUUID(),
    name: toText(value.name),
    category: toText(value.category),
    quantity: Number(value.quantity) || 0,
    unitPrice: Number(value.unitPrice) || 0,
    distribution: Object.fromEntries(
      Object.entries(distribution).map(([id, qty]) => [id, Number(qty) || 0]),
    ),
  };
};

const toSession = (value: unknown): GrocerySession | null => {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.people) || !Array.isArray(value.rows)) return null;
  return {
    id: toText(value.id) || crypto.randomUUID(),
    name: toText(value.name) || "Sesión importada",
    savedAt: toText(value.savedAt) || new Date().toISOString(),
    people: value.people.map(toPerson).filter((person) => person !== null),
    rows: value.rows.map(toRow).filter((row) => row !== null),
  };
};

const toSessions = (values: unknown[]) =>
  values.map(toSession).filter((session) => session !== null);

// ─── Store ───────────────────────────────────────────────────────────────────

let cachedRaw: string | null = null;
let cachedHistory: GrocerySession[] | "error" = NO_SESSIONS;

const parseHistory = (raw: string | null): GrocerySession[] | "error" => {
  if (raw === null) return NO_SESSIONS;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? toSessions(parsed) : "error";
  } catch {
    return "error";
  }
};

const readHistory = (): GrocerySession[] | "error" => {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // The browser can block storage altogether.
    return "error";
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedHistory = parseHistory(raw);
  }
  return cachedHistory;
};

const subscribe = (listener: () => void) => {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
};

export const useSessionHistory = () =>
  useSyncExternalStore<SessionHistory>(subscribe, readHistory, () => "loading");
