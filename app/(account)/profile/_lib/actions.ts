"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isTheme, THEME_COOKIE, THEME_COOKIE_MAX_AGE, type Theme } from "@/lib/theme";
import {
  AVATAR_EXTENSIONS,
  AVATAR_MAX_BYTES,
  sniffAvatarType,
  type AvatarProblem,
} from "./avatar";
import { normalizeName } from "./profile";

export type SaveResult = { ok: true; name: string; theme: Theme } | { ok: false };
export type UploadResult = { ok: true } | { ok: false; reason: AvatarProblem };

async function signedInClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, userId: data.user.id } : null;
}

/** Saves name and theme. The user id comes from the session, never the browser. */
export async function saveProfile(input: { name: string; theme: Theme }): Promise<SaveResult> {
  if (typeof input?.name !== "string" || !isTheme(input.theme)) return { ok: false };
  const name = normalizeName(input.name);
  const { theme } = input;

  try {
    const session = await signedInClient();
    if (!session) return { ok: false };

    const { data, error } = await session.supabase
      .from("profiles")
      .update({ name, theme })
      .eq("id", session.userId)
      .select("id");
    if (error || !data?.length) return { ok: false };
  } catch {
    return { ok: false };
  }

  (await cookies()).set(THEME_COOKIE, theme, {
    path: "/",
    sameSite: "lax",
    maxAge: THEME_COOKIE_MAX_AGE,
  });
  return { ok: true, name: name ?? "", theme };
}

/**
 * Uploads a new photo into the user's own folder, points the profile at it and
 * removes the previous upload. If anything fails the old photo stays.
 */
export async function uploadAvatar(formData: FormData): Promise<UploadResult> {
  const failed: UploadResult = { ok: false, reason: "failed" };
  const file = formData.get("avatar");
  if (!(file instanceof File)) return failed;
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, reason: "too-big" };

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffAvatarType(bytes);
    if (!type) return { ok: false, reason: "wrong-type" };

    const session = await signedInClient();
    if (!session) return failed;
    const { supabase, userId } = session;
    const bucket = supabase.storage.from("avatars");

    const previous = await supabase
      .from("profiles")
      .select("avatar_path")
      .eq("id", userId)
      .single<{ avatar_path: string | null }>();
    if (previous.error) return failed;

    const path = `${userId}/${crypto.randomUUID()}.${AVATAR_EXTENSIONS[type]}`;
    const upload = await bucket.upload(path, bytes, { contentType: type });
    if (upload.error) return failed;

    const update = await supabase
      .from("profiles")
      .update({ avatar_path: path })
      .eq("id", userId)
      .select("id");
    if (update.error || !update.data?.length) {
      await bucket.remove([path]);
      return failed;
    }

    // A leftover file is harmless, so a failed cleanup does not fail the upload.
    const old = previous.data.avatar_path;
    if (old) await bucket.remove([old]);
    return { ok: true };
  } catch {
    return failed;
  }
}
