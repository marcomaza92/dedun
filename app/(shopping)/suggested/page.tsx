import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import screen from "../lists/_components/Screen.module.css";
import SuggestedHeader from "./_components/SuggestedHeader";
import SuggestedLoadError from "./_components/SuggestedLoadError";
import SuggestedView from "./_components/SuggestedView";
import type { Suggested } from "./_lib/model";
import { loadSuggested } from "./_lib/repository";

export const metadata: Metadata = {
  title: "Lista sugerida | Dedun",
  description: "Lo que probablemente tengas que comprar el mes que viene",
};

export default async function SuggestedPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  // The middleware already guards this route; this covers an expired session.
  if (!auth.user) redirect(`${LOGIN_PATH}?next=%2Fsuggested`);

  // The name only decorates the header, so its failure does not block the page.
  const profile = await supabase
    .from("profiles")
    .select("name")
    .eq("id", auth.user.id)
    .single<{ name: string | null }>();
  const name = profile.data?.name ?? auth.user.email ?? "";

  let suggested: Suggested | null = null;
  try {
    suggested = await loadSuggested(supabase, auth.user.id);
  } catch (error) {
    console.error("could not load the suggested list", error);
  }

  if (suggested) return <SuggestedView initial={suggested} name={name} />;

  return (
    <div className={screen.screen}>
      <SuggestedHeader title="Lista sugerida" name={name} />
      <SuggestedLoadError />
    </div>
  );
}
