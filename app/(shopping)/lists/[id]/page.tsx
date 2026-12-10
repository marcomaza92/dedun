import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import ListEditor from "../_components/ListEditor";
import ListNotFound from "../_components/ListNotFound";
import LoadError from "../_components/LoadError";
import { ArrowLeft } from "../_components/icons";
import screen from "../_components/Screen.module.css";
import { isId } from "../_lib/fields";
import type { ListDetail } from "../_lib/model";
import { loadList } from "../_lib/repository";

export const metadata: Metadata = {
  title: "Tu lista | Dedun",
};

export default async function ListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`${LOGIN_PATH}?next=${encodeURIComponent(`/lists/${id}`)}`);

  let detail: ListDetail | null = null;
  let failed = false;
  try {
    detail = isId(id) ? await loadList(supabase, id) : null;
  } catch (error) {
    console.error("could not load the list", error);
    failed = true;
  }

  if (detail) return <ListEditor key={id} initial={detail} />;

  return (
    <div className={screen.screen}>
      <header className={screen.header}>
        <Link href="/lists" className={`${screen.iconButton} ${screen.back}`} aria-label="Volver a tus listas">
          <ArrowLeft />
        </Link>
      </header>
      <main className={screen.screen}>
        {failed ? (
          <LoadError
            title="No pudimos abrir tu lista"
            message="Revisá tu conexión e intentá de nuevo. Tu lista sigue guardada."
          />
        ) : (
          <ListNotFound />
        )}
      </main>
    </div>
  );
}
