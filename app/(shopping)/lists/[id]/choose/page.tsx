import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import ListNotFound from "../../_components/ListNotFound";
import LoadError from "../../_components/LoadError";
import screen from "../../_components/Screen.module.css";
import { ArrowLeft } from "../../_components/icons";
import { isId } from "../../_lib/fields";
import ChoiceScreen from "./_components/ChoiceScreen";
import type { ChoiceData } from "./_lib/model";
import { loadChoiceData } from "./_lib/repository";

export const metadata: Metadata = {
  title: "Elegí un producto | Dedun",
};

export default async function ChoosePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`${LOGIN_PATH}?next=${encodeURIComponent(`/lists/${id}/choose`)}`);

  let data: ChoiceData | null = null;
  let failed = false;
  try {
    data = isId(id) ? await loadChoiceData(supabase, id) : null;
  } catch (error) {
    console.error("could not load the products to choose", error);
    failed = true;
  }

  if (data) return <ChoiceScreen key={id} listId={id} initial={data} />;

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
