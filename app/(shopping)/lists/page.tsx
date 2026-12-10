import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import HistoryHeader from "./_components/HistoryHeader";
import HistoryView from "./_components/HistoryView";
import LoadError from "./_components/LoadError";
import screen from "./_components/Screen.module.css";
import type { History } from "./_lib/model";
import { loadHistory } from "./_lib/repository";

export const metadata: Metadata = {
  title: "Mis listas | Dedun",
  description: "Tus listas de compras y tu historial",
};

export default async function ListsPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  // The middleware already guards this route; this covers an expired session.
  if (!auth.user) redirect(`${LOGIN_PATH}?next=%2Flists`);

  // The name only decorates the header, so its failure does not block the page.
  const profile = await supabase
    .from("profiles")
    .select("name")
    .eq("id", auth.user.id)
    .single<{ name: string | null }>();

  let history: History | null = null;
  try {
    history = await loadHistory(supabase);
  } catch (error) {
    console.error("could not load the lists", error);
  }

  return (
    <div className={screen.screen}>
      <HistoryHeader name={profile.data?.name ?? auth.user.email ?? ""} />
      <main className={screen.screen}>
        {history ? (
          <HistoryView initial={history} />
        ) : (
          <LoadError
            title="No pudimos cargar tus listas"
            message="Revisá tu conexión e intentá de nuevo. Tus listas siguen guardadas."
          />
        )}
      </main>
    </div>
  );
}
