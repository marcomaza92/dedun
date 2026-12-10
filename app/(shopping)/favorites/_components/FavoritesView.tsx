"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import Button from "../../lists/_components/Button";
import ErrorBanner from "../../lists/_components/ErrorBanner";
import screen from "../../lists/_components/Screen.module.css";
import { fetchFavorites, setFavorite } from "../_lib/actions";
import { MIN_LISTS, sections } from "../_lib/derive";
import type { FavoriteProduct, FavoriteState } from "../_lib/model";
import FavoriteCard from "./FavoriteCard";
import FavoritesHeader from "./FavoritesHeader";
import styles from "./FavoritesView.module.css";
import UndoToast from "./UndoToast";
import { EyeOff, Heart, Pin } from "./icons";

const KEY = ["favorites"];

type Change = { product: FavoriteProduct; to: FavoriteState };

type Props = { initial: FavoriteProduct[]; name: string };

export default function FavoritesView({ initial, name }: Props) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => fetchFavorites(), initialData: initial });
  // In the address, so the browser's back button leaves the hidden products.
  const showingHidden = useSearchParams().get("view") === "hidden";
  const openedHere = useRef(false);
  /** The product as it was before it was hidden. */
  const [justHidden, setJustHidden] = useState<FavoriteProduct | null>(null);
  const [failed, setFailed] = useState(false);

  const setState = (productId: string, state: FavoriteState) =>
    queryClient.setQueryData<FavoriteProduct[]>(KEY, (all) =>
      all?.map((p) => (p.productId === productId ? { ...p, state } : p)),
    );

  const save = useMutation({
    mutationKey: KEY,
    // One at a time, so "hide" and then "undo" arrive in that order.
    scope: { id: "favorites" },
    mutationFn: async ({ product, to }: Change) => {
      if (!(await setFavorite(product.productId, to))) throw new Error("not saved");
    },
    onMutate: async ({ product, to }) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      setState(product.productId, to);
    },
    onError: (_error, { product }) => {
      setState(product.productId, product.state);
      setJustHidden(null);
      setFailed(true);
    },
    onSettled: () => {
      // Asking while another change is on its way would bring back the old state.
      if (queryClient.isMutating({ mutationKey: KEY }) === 1) {
        void queryClient.invalidateQueries({ queryKey: KEY });
      }
    },
  });

  const change = (product: FavoriteProduct, to: FavoriteState) => {
    setFailed(false);
    setJustHidden(to === "hidden" ? product : null);
    save.mutate({ product, to });
  };

  const showHidden = () => {
    setJustHidden(null);
    openedHere.current = true;
    window.history.pushState(null, "", "/favorites?view=hidden");
    window.scrollTo(0, 0);
  };

  const showFavorites = () => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", "/favorites");
    }
  };

  const { pinned, frequent, hidden } = sections(data);
  const error = failed && (
    <ErrorBanner title="No pudimos guardar el cambio">Revisá tu conexión e intentá de nuevo.</ErrorBanner>
  );
  const hiddenLink = hidden.length > 0 && (
    <Button variant="link" className={styles.hiddenLink} onClick={showHidden}>
      <EyeOff size={20} /> Ver productos ocultos ({hidden.length})
    </Button>
  );
  const toast = justHidden && (
    <UndoToast
      key={justHidden.productId}
      message={`Ocultaste ${justHidden.name}.`}
      onUndo={() => change({ ...justHidden, state: "hidden" }, justHidden.state)}
      onDismiss={() => setJustHidden(null)}
    />
  );

  const cards = (products: FavoriteProduct[]) => (
    <ul className={styles.grid}>
      {products.map((product) => (
        <li key={product.productId}>
          <FavoriteCard product={product} onChange={(to) => change(product, to)} />
        </li>
      ))}
    </ul>
  );

  if (showingHidden) {
    return (
      <div className={screen.screen}>
        <FavoritesHeader title="Ocultos" name={name} onBack={showFavorites} />
        <main className={styles.page}>
          {error}
          <p className={styles.hint}>
            {hidden.length > 0
              ? "Podés volver a mostrarlos cuando quieras."
              : "No tenés productos ocultos."}
          </p>
          {cards(hidden)}
        </main>
        <div className={styles.footer}>
          <Button variant="primary" onClick={showFavorites}>
            Volver a favoritos
          </Button>
        </div>
      </div>
    );
  }

  if (pinned.length === 0 && frequent.length === 0) {
    return (
      <div className={screen.screen}>
        <FavoritesHeader title="Favoritos" name={name} />
        <main className={styles.empty}>
          {error}
          <EmptyState
            icon={<Heart />}
            title="Todavía no hay favoritos"
            description="Los productos que elijas seguido van a aparecer acá."
            action={{ label: "Ir a mis listas", href: "/lists" }}
          />
          {hiddenLink}
        </main>
        {toast}
      </div>
    );
  }

  return (
    <div className={screen.screen}>
      <FavoritesHeader title="Favoritos" name={name} />
      <main className={styles.page}>
        {error}
        {pinned.length > 0 && (
          <section className={styles.section} aria-labelledby="pinned-heading">
            <h2 id="pinned-heading" className={styles.heading}>
              <Pin size={16} /> Fijados
            </h2>
            {cards(pinned)}
          </section>
        )}
        {frequent.length > 0 && (
          <section className={styles.section} aria-labelledby="frequent-heading">
            <h2 id="frequent-heading" className={styles.heading}>
              Los que elegís seguido
            </h2>
            <p className={`${styles.hint} ${styles.wideOnly}`}>
              Aparecen acá cuando los elegís en {MIN_LISTS} listas o más.
            </p>
            {cards(frequent)}
          </section>
        )}
        {hiddenLink}
      </main>
      {toast}
      <div className={styles.footer}>
        <Link href="/lists" className={styles.footerLink}>
          Ir a mis listas
        </Link>
      </div>
    </div>
  );
}
