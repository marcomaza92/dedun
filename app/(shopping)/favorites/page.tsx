import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";
import LoadError from "../lists/_components/LoadError";
import screen from "../lists/_components/Screen.module.css";
import FavoritesHeader from "./_components/FavoritesHeader";
import FavoritesView from "./_components/FavoritesView";
import type { FavoriteProduct } from "./_lib/model";
import { loadFavorites } from "./_lib/repository";

export const metadata: Metadata = {
  title: "Favoritos | Dedun",
  description: "Los productos que elegís seguido",
};

export default async function FavoritesPage() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  // The middleware already guards this route; this covers an expired session.
  if (!auth.user) redirect(`${LOGIN_PATH}?next=%2Ffavorites`);

  // The name only decorates the header, so its failure does not block the page.
  const profile = await supabase
    .from("profiles")
    .select("name")
    .eq("id", auth.user.id)
    .single<{ name: string | null }>();
  const name = profile.data?.name ?? auth.user.email ?? "";

  let favorites: FavoriteProduct[] | null = null;
  try {
    favorites = await loadFavorites(supabase);
  } catch (error) {
    console.error("could not load the favorites", error);
  }

  if (favorites) return <FavoritesView initial={favorites} name={name} />;

  return (
    <div className={screen.screen}>
      <FavoritesHeader title="Favoritos" name={name} />
      <main className={screen.screen}>
        <LoadError
          title="No pudimos cargar tus favoritos"
          message="Revisá tu conexión e intentá de nuevo. Tus favoritos siguen guardados."
        />
      </main>
    </div>
  );
}
