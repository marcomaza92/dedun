import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, safeNextPath } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import { isTheme, THEME_COOKIE, THEME_COOKIE_MAX_AGE } from "@/lib/theme";

/** Applies the theme saved in the profile to this device. Never blocks sign-in. */
async function restoreTheme(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  try {
    const { data } = await supabase
      .from("profiles")
      .select("theme")
      .eq("id", userId)
      .single<{ theme: string }>();
    if (!isTheme(data?.theme)) return;
    (await cookies()).set(THEME_COOKIE, data.theme, {
      path: "/",
      sameSite: "lax",
      maxAge: THEME_COOKIE_MAX_AGE,
    });
  } catch {
    // The profile page syncs it again later.
  }
}

/**
 * Google sends the user back here through Supabase with `?code=`. Exchange it
 * for a session cookie. A cancelled or failed sign-in has no code (or an
 * `error` param) and returns to the login screen in its error state.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const failure = NextResponse.redirect(`${origin}${LOGIN_PATH}?error=google`);

  const code = searchParams.get("code");
  if (!code || searchParams.get("error")) return failure;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return failure;
    await restoreTheme(supabase, data.user.id);
  } catch {
    return failure;
  }

  return NextResponse.redirect(`${origin}${next}`);
}
