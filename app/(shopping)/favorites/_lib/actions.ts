"use server";

import { createClient } from "@/lib/supabase/server";
import { isId } from "../../lists/_lib/fields";
import type { FavoriteProduct, FavoriteState } from "./model";
import * as repository from "./repository";

// Server actions can be called with anything, so every argument is checked.

const STATES: readonly FavoriteState[] = ["pinned", "hidden", "none"];

async function signedIn() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  return data.user ? db : null;
}

/** Throws on failure, so the screen keeps what it has. */
export async function fetchFavorites(): Promise<FavoriteProduct[]> {
  const db = await signedIn();
  if (!db) throw new Error("Not signed in");
  return repository.loadFavorites(db);
}

export async function setFavorite(productId: string, state: FavoriteState): Promise<boolean> {
  if (!isId(productId) || !STATES.includes(state)) return false;
  try {
    const db = await signedIn();
    return db ? await repository.saveFavorite(db, productId, state) : false;
  } catch (error) {
    console.error("could not save the favorite", error);
    return false;
  }
}
