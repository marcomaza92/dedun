import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, safeNextPath } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";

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
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return failure;
  } catch {
    return failure;
  }

  return NextResponse.redirect(`${origin}${next}`);
}
