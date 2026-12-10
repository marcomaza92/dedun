"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LOGIN_PATH, safeNextPath } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import { THEME_COOKIE } from "@/lib/theme";

const LOGIN_ERROR = `${LOGIN_PATH}?error=google`;

/** Previews have their own URLs, so build the callback from the request origin. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = safeNextPath(formData.get("next")?.toString());
  const origin = await requestOrigin();

  let url: string | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (!error) url = data.url;
  } catch {
    // Missing config or network failure: show the same error state.
  }

  // redirect() throws, so it stays outside the try/catch.
  redirect(url ?? LOGIN_ERROR);
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  // The next person on this device should not inherit the theme.
  (await cookies()).delete(THEME_COOKIE);
  redirect(LOGIN_PATH);
}
