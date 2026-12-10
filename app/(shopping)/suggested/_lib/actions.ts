"use server";

import { createClient } from "@/lib/supabase/server";
import { parseItemFields } from "../../lists/_lib/fields";
import type { NewListRow, Suggested } from "./model";
import * as repository from "./repository";
import {
  MAX_FACTOR,
  MIN_FACTOR,
  monthName,
  SEASON_CATEGORIES,
  type SeasonRule,
} from "./season";

// Server actions can be called with anything, so every argument is checked.

const MAX_ROWS = 500;
const MAX_RULES = SEASON_CATEGORIES.length * 12;

async function signedIn() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return data.user ? { db, userId: data.user.id } : null;
}

/** Throws on failure, so the screen keeps what it has. */
export async function fetchSuggested(): Promise<Suggested> {
  const session = await signedIn();
  if (!session) throw new Error("Not signed in");
  return repository.loadSuggested(session.db, session.userId);
}

const isMonth = (month: unknown): month is number =>
  Number.isInteger(month) && (month as number) >= 1 && (month as number) <= 12;

function parseRule(input: unknown): SeasonRule | null {
  if (typeof input !== "object" || input === null) return null;
  const { category, month, factor } = input as Record<string, unknown>;
  const known = SEASON_CATEGORIES.find((c) => c === category);
  if (!known || !isMonth(month)) return null;
  if (typeof factor !== "number" || !(factor >= MIN_FACTOR && factor <= MAX_FACTOR)) return null;
  return { category: known, month, factor: Math.round(factor * 100) / 100 };
}

export async function saveSeasonRules(changes: SeasonRule[]): Promise<boolean> {
  if (!Array.isArray(changes) || changes.length > MAX_RULES) return false;
  const rules = changes.map(parseRule);
  if (!rules.every((rule) => rule !== null)) return false;
  try {
    const session = await signedIn();
    return session ? await repository.saveSeasonRules(session.db, session.userId, rules) : false;
  } catch (error) {
    console.error("could not save the season factors", error);
    return false;
  }
}

/** Creates "Compra de <month>" with these products. Returns its id. */
export async function createSuggestedList(
  month: number,
  rows: NewListRow[],
): Promise<string | null> {
  if (!isMonth(month) || !Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
    return null;
  }
  const parsed = rows.map((row) => parseItemFields({ ...row, unitPrice: null, split: {} }));
  if (!parsed.every((row) => row !== null)) return null;
  try {
    const session = await signedIn();
    return session
      ? await repository.createListWith(session.db, `Compra de ${monthName(month)}`, parsed)
      : null;
  } catch (error) {
    console.error("could not create the suggested list", error);
    return null;
  }
}
