import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import { isTheme, type Theme } from "@/lib/theme";

export type Profile = {
  name: string;
  email: string;
  theme: Theme;
  /** The uploaded photo, else the Google one, else null. */
  photoUrl: string | null;
};

type ProfileRow = {
  name: string | null;
  avatar_url: string | null;
  avatar_path: string | null;
  theme: string;
};

const SIGNED_URL_SECONDS = 60 * 60;

/** The signed-in user's profile, or null when it could not be read. */
export async function loadProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  // The middleware already guards this route; this covers an expired session.
  if (!user) redirect(`${LOGIN_PATH}?next=%2Fprofile`);

  const { data, error } = await supabase
    .from("profiles")
    .select("name, avatar_url, avatar_path, theme")
    .eq("id", user.id)
    .single<ProfileRow>();
  if (error || !data) return null;

  let photoUrl = data.avatar_url;
  if (data.avatar_path) {
    const signed = await supabase.storage
      .from("avatars")
      .createSignedUrl(data.avatar_path, SIGNED_URL_SECONDS);
    photoUrl = signed.data?.signedUrl ?? photoUrl;
  }

  return {
    name: data.name ?? "",
    email: user.email ?? "",
    theme: isTheme(data.theme) ? data.theme : "system",
    photoUrl,
  };
}
