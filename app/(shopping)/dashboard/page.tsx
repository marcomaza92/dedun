import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import LoadError from "../lists/_components/LoadError";
import screen from "../lists/_components/Screen.module.css";
import DashboardHeader from "./_components/DashboardHeader";
import DashboardView from "./_components/DashboardView";
import type { Dashboard } from "./_lib/model";
import { loadDashboard } from "./_lib/repository";

export const metadata: Metadata = {
  title: "Estadísticas | Dedun",
  description: "Cómo cambiaron tus precios y en qué podés gastar menos",
};

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  // The middleware already guards this route; this covers an expired session.
  if (!auth.user) redirect(`${LOGIN_PATH}?next=%2Fdashboard`);

  // The name only decorates the header, so its failure does not block the page.
  const profile = await supabase
    .from("profiles")
    .select("name")
    .eq("id", auth.user.id)
    .single<{ name: string | null }>();
  const name = profile.data?.name ?? auth.user.email ?? "";

  let dashboard: Dashboard | null = null;
  try {
    dashboard = await loadDashboard(supabase);
  } catch (error) {
    console.error("could not load the dashboard", error);
  }

  if (dashboard) return <DashboardView data={dashboard} name={name} />;

  return (
    <div className={screen.screen}>
      <DashboardHeader name={name} />
      <main className={screen.screen}>
        <LoadError
          title="No pudimos cargar tus estadísticas"
          message="Revisá tu conexión e intentá de nuevo. Tus compras siguen guardadas."
        />
      </main>
    </div>
  );
}
