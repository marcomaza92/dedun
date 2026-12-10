"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import { priceListBatch } from "@/lib/pricing/actions";
import { isNotSynced, isStale, normalizeQuery } from "@/lib/pricing/query";
import type { ItemPricing, PauseReason } from "@/lib/pricing/types";
import { STORE_IDS } from "@/lib/stores/types";
import Button from "../../../_components/Button";
import buttonStyles from "../../../_components/Button.module.css";
import ErrorBanner from "../../../_components/ErrorBanner";
import ListNotFound from "../../../_components/ListNotFound";
import screen from "../../../_components/Screen.module.css";
import { ArrowLeft, Basket, CheckCircle } from "../../../_components/icons";
import { plural, quantityLabel } from "../../../_lib/format";
import { NOT_SYNCED_MESSAGE, pausedMessage, progressLabel } from "../../../_lib/pricing-copy";
import { usePricing } from "../../../_lib/usePricing";
import * as actions from "../_lib/actions";
import { compareStores, needsChoice } from "../_lib/choices";
import type { ChoiceData, ChoiceItem, MatchResult, RememberResult } from "../_lib/model";
import { buildOptions, suggestions, type Option } from "../_lib/options";
import { refreshRemembered } from "../_lib/refresh";
import ChoiceProgress from "./ChoiceProgress";
import styles from "./ChoiceScreen.module.css";
import OptionLists from "./OptionLists";
import SearchAgain from "./SearchAgain";
import SkeletonLists from "./SkeletonLists";
import StateMessage from "./StateMessage";
import { STORE_NAMES } from "./StoreName";
import { TotalsPanel, TotalsStrip } from "./StoreTotals";
import TotalsComparison from "./TotalsComparison";
import { Pause, SearchX, WifiOff } from "./icons";

/** A search with other words, for one product. */
type Search = { query: string; running: boolean; pricing?: ItemPricing };

const toCents = (price: number) => Math.round(price * 100) / 100;

export default function ChoiceScreen({ listId, initial }: { listId: string; initial: ChoiceData }) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ["choice", listId], [listId]);
  const { data } = useQuery({
    queryKey,
    queryFn: () => actions.fetchChoiceData(listId),
    initialData: initial,
  });
  const items = useMemo(() => data?.items ?? [], [data]);
  const pricingItems = useMemo(() => items.map(({ id, name }) => ({ id, name })), [items]);
  const pricing = usePricing(listId, pricingItems);

  /** Until remembered products are applied, nothing is asked. */
  const [refreshing, setRefreshing] = useState(initial.items.length > 0);
  /** Chosen products still being looked up in the other store. */
  const [checking, setChecking] = useState(0);
  /** The user asked for the totals with products still to choose. */
  const [comparing, setComparing] = useState(false);
  /** Products the user asked to see again. */
  const [revisit, setRevisit] = useState<ReadonlySet<string>>(new Set());
  const [searches, setSearches] = useState<Record<string, Search>>({});
  /** Products the store search was already started for, so pausing sticks. */
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const [writing, setWriting] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  /** Products picked here whose Dino price turned out not to be synced yet. */
  const [awaitingDino, setAwaitingDino] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const refreshed = useRef(false);
  useEffect(() => {
    if (refreshed.current || initial.items.length === 0) return;
    refreshed.current = true;
    void (async () => {
      const complete = await refreshRemembered(
        listId,
        initial.items.map((other) => other.id),
      );
      await queryClient.invalidateQueries({ queryKey });
      if (!complete) {
        setProblem("No pudimos actualizar algunos precios. Volvé a entrar en un rato.");
      }
      setRefreshing(false);
    })();
  }, [initial, listId, queryClient, queryKey]);

  const item = items.find((other) => needsChoice(other) || revisit.has(other.id));
  const search = item ? searches[item.id] : undefined;
  const stored = item ? pricing.results.get(item.id) : undefined;
  const found = search
    ? search.pricing
    : item && stored?.query === normalizeQuery(item.name)
      ? stored
      : undefined;
  const running = pricing.status === "running";
  const { loaded, start } = pricing;

  // Look in the stores as soon as a product has nothing to show, or a sync may
  // have saved something newer since.
  const outdated =
    found && STORE_IDS.some((s) => isNotSynced(found.stores[s]) || isStale(found.stores[s]));
  const unpriced = item && !search && (!found || outdated) ? item.id : null;
  useEffect(() => {
    if (!unpriced || refreshing || !loaded || running || started.has(unpriced)) return;
    setStarted((current) => new Set(current).add(unpriced));
    start();
  }, [unpriced, refreshing, loaded, running, started, start]);

  const options = useMemo(() => {
    if (!item || !found) return null;
    return buildOptions({
      query: found.query,
      itemName: item.name,
      measure: item.measure,
      products: STORE_IDS.flatMap((store) => {
        const result = found.stores[store];
        return result?.status === "ok" ? result.products : [];
      }),
      bought: data?.bought ?? [],
    });
  }, [item, found, data]);

  // `null` means the list was deleted somewhere else while this was open.
  if (!data) return <ListNotFound />;

  const listHref = `/lists/${listId}`;
  const comparison = compareStores(items);
  const chosen = comparison.chosen.length;
  const skipped = items.filter((other) => other.matchStatus === "skipped");
  const totals = comparison.stores;
  const dino = found?.stores.dino;
  const dinoNotSynced = isNotSynced(dino);
  const failedStores = found
    ? STORE_IDS.filter(
        (store) => found.stores[store]?.status !== "ok" && !isNotSynced(found.stores[store]),
      )
    : [];
  const unsynced = new Set(
    items
      .filter(
        (other) =>
          other.prices.dino === undefined &&
          (awaitingDino.has(other.id) || isNotSynced(pricing.results.get(other.id)?.stores.dino)),
      )
      .map((other) => other.id),
  );
  const noOptions = options !== null && options.popular.length === 0;
  const searching =
    !!item &&
    (!!search?.running ||
      (!search && !found && (!loaded || running || !started.has(item.id))) ||
      (running && noOptions && (failedStores.length > 0 || dinoNotSynced)));
  const view = !item
    ? "done"
    : writing
      ? "write"
      : searching
        ? "searching"
        : !found || (noOptions && failedStores.length > 0)
          ? "failed"
          : noOptions
            ? "empty"
            : "pick";
  const picked = options
    ? [...options.popular, ...options.cheapest].find((option) => option.key === selected)
    : undefined;

  const moveOn = (itemId: string) => {
    setSelected(null);
    setWriting(false);
    setRevisit((current) => new Set([...current].filter((id) => id !== itemId)));
    setSearches((current) => {
      const next = { ...current };
      delete next[itemId];
      return next;
    });
    window.scrollTo(0, 0);
  };

  /** Shows what was just saved without waiting for the list to load again. */
  const put = (itemId: string, change: Partial<ChoiceItem>) =>
    queryClient.setQueryData<ChoiceData | null>(queryKey, (current) =>
      current
        ? {
            ...current,
            items: current.items.map((other) =>
              other.id === itemId ? { ...other, ...change } : other,
            ),
          }
        : current,
    );

  const write = async (work: () => Promise<MatchResult>): Promise<number | null> => {
    setSaving(true);
    setProblem("");
    const result = await work().catch((): MatchResult => ({ status: "failed" }));
    setSaving(false);
    if (result.status === "saved") return result.version;
    if (result.status === "conflict") {
      setProblem("Este producto cambió en otro dispositivo. Ya lo actualizamos: elegí de nuevo.");
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey });
    } else {
      setProblem("No pudimos guardar. Revisá tu conexión e intentá de nuevo.");
    }
    return null;
  };

  const choose = async (target: ChoiceItem, option: Option) => {
    const { store, storeProductId, barcode } = option.product;
    const query = found?.query ?? normalizeQuery(target.name);
    const price = toCents(option.product.price);

    // What this search already says about both stores, shown while we check.
    const prices = { [store]: price };
    const searched = found?.stores.dino;
    const dinoSeenAt = searched?.status === "ok" ? searched.fetchedAt : undefined;
    for (const other of STORE_IDS) {
      const result = found?.stores[other];
      const same =
        other !== store && barcode && result?.status === "ok"
          ? result.products.find((p) => p.barcode === barcode && p.inStock !== false)
          : undefined;
      if (same) prices[other] = toCents(same.price);
    }

    const version = await write(() => actions.chooseProduct(target.id, target.version, price));
    if (version === null) return;
    put(target.id, {
      matchStatus: "matched",
      unitPrice: price,
      version,
      prices,
      pricedAt: prices.dino === undefined ? {} : { dino: dinoSeenAt },
      outdated: false,
    });
    moveOn(target.id);

    setChecking((count) => count + 1);
    const result = await actions
      .rememberChoice(target.id, { store, storeProductId, barcode, query })
      .catch((): RememberResult => ({ status: "failed" }));
    setChecking((count) => count - 1);
    if (result.status === "remembered") {
      put(target.id, { prices: result.prices, pricedAt: result.pricedAt });
      if (result.unsynced.includes("dino")) {
        setAwaitingDino((current) => new Set(current).add(target.id));
      }
    } else {
      setProblem(
        `Guardamos el precio de “${target.name}”, pero no pudimos recordar el producto para comparar tiendas.`,
      );
    }
  };

  const skip = async (target: ChoiceItem) => {
    const version = await write(() => actions.skipProduct(target.id, target.version));
    if (version === null) return;
    put(target.id, { matchStatus: "skipped", version, prices: {}, pricedAt: {} });
    moveOn(target.id);
  };

  const searchFor = async (itemId: string, query: string) => {
    setWriting(false);
    setSelected(null);
    setSearches((current) => ({ ...current, [itemId]: { query, running: true } }));
    const response = await priceListBatch([{ id: itemId, name: query }]).catch(() => null);
    const result = response?.ok ? response.items[0] : undefined;
    setSearches((current) =>
      // Dropped or replaced while we were waiting: this answer is old.
      current[itemId]?.query === query
        ? {
            ...current,
            [itemId]: {
              query,
              running: false,
              pricing: result && { itemId, query, stores: result.stores },
            },
          }
        : current,
    );
  };

  const cancelSearch = (itemId: string) =>
    setSearches((current) => {
      const next = { ...current };
      delete next[itemId];
      return next;
    });

  const summaryView = !refreshing && items.length > 0 && (!item || comparing);
  const header = (
    <header className={screen.header}>
      {summaryView && item ? (
        <button
          type="button"
          className={`${screen.iconButton} ${screen.back}`}
          aria-label="Seguir eligiendo"
          onClick={() => setComparing(false)}
        >
          <ArrowLeft />
        </button>
      ) : view === "write" ? (
        <button
          type="button"
          className={`${screen.iconButton} ${screen.back}`}
          aria-label="Volver a las opciones"
          onClick={() => setWriting(false)}
        >
          <ArrowLeft />
        </button>
      ) : (
        <Link
          href={listHref}
          className={`${screen.iconButton} ${screen.back}`}
          aria-label="Volver a la lista"
        >
          <ArrowLeft />
        </Link>
      )}
      <h1 className={`${screen.title} ${styles.title}`}>
        {summaryView
          ? "Totales por tienda"
          : view === "write"
            ? "Buscar con otras palabras"
            : "Elegí un producto"}
      </h1>
      {item && !summaryView && !refreshing && view === "pick" && (
        <Button variant="link" disabled={saving} onClick={() => skip(item)}>
          Omitir
        </Button>
      )}
    </header>
  );

  const listLink = (
    <Link href={listHref} className={`${buttonStyles.button} ${buttonStyles.primary}`}>
      Volver a la lista
    </Link>
  );

  const errorBanner = problem && <ErrorBanner title="Algo salió mal">{problem}</ErrorBanner>;

  if (items.length === 0) {
    return (
      <div className={screen.screen}>
        {header}
        <main className={styles.single}>
          <div className={styles.middle}>
            <EmptyState
              icon={<Basket />}
              title="Tu lista está vacía"
              description="Anotá lo que necesitás comprar y después elegí cada producto."
              action={{ label: "Volver a la lista", href: listHref }}
            />
          </div>
        </main>
      </div>
    );
  }

  if (refreshing) {
    return (
      <div className={screen.screen} aria-busy="true">
        {header}
        <main className={styles.single}>
          <p className={styles.searching} role="status">
            Buscando los productos que ya conocemos…
          </p>
          <SkeletonLists />
        </main>
      </div>
    );
  }

  if (summaryView || !item) {
    /** Goes through these again, one at a time. */
    const review = (again: ChoiceItem[]) => {
      setRevisit(new Set(again.map((other) => other.id)));
      setComparing(false);
      window.scrollTo(0, 0);
    };
    return (
      <div className={screen.screen}>
        {header}
        <main className={styles.wide}>
          {errorBanner}
          <h2 className={styles.done}>
            <CheckCircle />
            {chosen === items.length
              ? items.length === 1
                ? "Elegiste el producto"
                : `Elegiste los ${items.length} productos`
              : `Elegiste ${chosen} de ${plural(items.length, "producto", "productos")}`}
          </h2>
          {checking > 0 ? (
            <p className={styles.searching} role="status">
              Comparando precios en Dino y Carrefour…
            </p>
          ) : chosen > 0 ? (
            <>
              <TotalsComparison comparison={comparison} unsynced={unsynced} />
              <p className={styles.note}>
                {comparison.chosen.some((other) => other.outdated)
                  ? "Son estimados, con los últimos precios que vimos en Córdoba."
                  : "Son estimados, con los precios de hoy en Córdoba."}
              </p>
            </>
          ) : (
            <p className={styles.note}>
              Elegí al menos un producto para comparar lo que sale en cada tienda.
            </p>
          )}
          <div className={styles.actions}>
            {listLink}
            {skipped.length > 0 && (
              <Button variant="link" onClick={() => review(skipped)}>
                Revisar los omitidos
              </Button>
            )}
            {chosen > 0 && (
              <Button variant="link" onClick={() => review(comparison.chosen)}>
                Revisar mis elecciones
              </Button>
            )}
          </div>
        </main>
      </div>
    );
  }

  const heading = (
    <div className={styles.heading}>
      <h2 className={styles.name}>{item.name}</h2>
      <p className={styles.quantity}>
        En tu lista: {quantityLabel(item.quantity, item.measure?.name ?? null)}
      </p>
    </div>
  );

  if (view === "write") {
    return (
      <div className={screen.screen}>
        {header}
        <SearchAgain
          query={search?.query ?? normalizeQuery(item.name)}
          suggestions={suggestions(search?.query ?? item.name, options)}
          onSearch={(query) => searchFor(item.id, query)}
          onBack={() => setWriting(false)}
        >
          {heading}
        </SearchAgain>
      </div>
    );
  }

  const writeButton = (variant: "primary" | "secondary" | "link", className?: string) => (
    <Button variant={variant} className={className} onClick={() => setWriting(true)}>
      Buscar con otras palabras
    </Button>
  );

  if (view === "failed" || view === "empty") {
    const reason: PauseReason | undefined = !search && !found ? pricing.reason : undefined;
    const paused = reason?.kind === "aborted";
    const limit = failedStores
      .map((store) => found?.stores[store])
      .find((result) => result?.status === "error" && result.kind === "limit");
    const description = limit
      ? pausedMessage({
          kind: "limit",
          retryAfterMs: limit.status === "error" ? limit.retryAfterMs : undefined,
        })
      : reason && reason.kind !== "network"
        ? pausedMessage(reason)
        : dinoNotSynced
          ? `${NOT_SYNCED_MESSAGE} y Carrefour no respondió. Lo que ya elegiste está guardado.`
          : failedStores.length === 1
          ? `${STORE_NAMES[failedStores[0]]} no respondió y la otra tienda no tiene opciones. Lo que ya elegiste está guardado.`
          : "Dino y Carrefour no respondieron. Lo que ya elegiste está guardado.";
    const retry = () => (search ? void searchFor(item.id, search.query) : start());

    return (
      <div className={screen.screen}>
        {header}
        <main className={styles.single}>
          {errorBanner}
          <ChoiceProgress chosen={chosen} count={items.length} />
          {heading}
          <div className={styles.middle}>
            {view === "empty" ? (
              <EmptyState
                icon={<SearchX />}
                title={dinoNotSynced ? NOT_SYNCED_MESSAGE : "No encontramos opciones"}
                description={
                  dinoNotSynced
                    ? "Y en Carrefour no encontramos opciones para este producto."
                    : "No encontramos suficientes opciones para este producto."
                }
              />
            ) : (
              <StateMessage
                icon={paused ? <Pause /> : <WifiOff />}
                title={paused ? "Pausaste la búsqueda" : "No pudimos buscar en las tiendas"}
                description={description}
              />
            )}
          </div>
          <div className={styles.actions}>
            {view === "empty" ? (
              writeButton("primary")
            ) : (
              <Button variant="primary" onClick={retry}>
                {paused ? "Seguir buscando" : "Intentar de nuevo"}
              </Button>
            )}
            <Button variant="link" disabled={saving} onClick={() => skip(item)}>
              Omitir este producto
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const waiting = view === "searching";
  const stop = search ? (
    <Button variant="secondary" onClick={() => cancelSearch(item.id)}>
      Volver a las opciones
    </Button>
  ) : (
    <Button
      variant="secondary"
      disabled={!running}
      onClick={() => {
        // Otherwise a product this run had not reached would start it again.
        setStarted((current) => new Set(current).add(item.id));
        pricing.cancel();
      }}
    >
      Pausar la búsqueda
    </Button>
  );
  const use = (
    <Button
      variant="primary"
      disabled={!picked || saving}
      onClick={() => picked && choose(item, picked)}
    >
      {saving ? "Guardando…" : picked ? "Usar este producto" : "Elegí una opción"}
    </Button>
  );

  return (
    <div className={screen.screen}>
      {header}
      <main className={styles.layout}>
        <div className={styles.content}>
          {errorBanner}
          {waiting && (
            <div className={styles.searching} role="status">
              {!search && <p className={styles.count}>{progressLabel(pricing.progress)}</p>}
              {!search && (
                <progress
                  className={styles.bar}
                  max={pricing.progress.total}
                  value={pricing.progress.done}
                  aria-label="Avance de la búsqueda de precios"
                />
              )}
              <p>Buscando opciones en Dino y Carrefour…</p>
            </div>
          )}
          <div className={styles.intro}>
            {!waiting && <ChoiceProgress chosen={chosen} count={items.length} />}
            {heading}
          </div>
          {!waiting && search && (
            <p className={styles.note}>Resultados para “{search.query}”.</p>
          )}
          {!waiting && failedStores.length > 0 && (
            <div className={styles.partial} role="status">
              <p>
                {STORE_NAMES[failedStores[0]]} no respondió: estas opciones son de la otra tienda.
              </p>
              <Button
                variant="link"
                disabled={running}
                onClick={() => (search ? void searchFor(item.id, search.query) : start())}
              >
                Intentar de nuevo
              </Button>
            </div>
          )}
          {!waiting && dinoNotSynced && (
            <div className={styles.partial} role="status">
              <p>{NOT_SYNCED_MESSAGE}: estas opciones son de Carrefour.</p>
            </div>
          )}
          {waiting || !options ? (
            <SkeletonLists />
          ) : (
            <>
              <OptionLists
                key={item.id}
                options={options}
                bothStores={failedStores.length === 0 && !dinoNotSynced}
                selected={selected}
                dinoSavedAt={dino?.status === "ok" && dino.saved ? dino.fetchedAt : undefined}
                onSelect={(option) => setSelected(option.key)}
                onSearchAgain={() => setWriting(true)}
              />
              {writeButton("link", styles.phoneOnly)}
            </>
          )}
        </div>

        <aside className={styles.summary} aria-label="Resumen">
          <TotalsPanel totals={totals} chosen={chosen} count={items.length} searching={waiting} />
          {waiting ? (
            stop
          ) : (
            <>
              {use}
              {writeButton("secondary")}
              <Button variant="link" onClick={() => setComparing(true)}>
                Ver totales por tienda
              </Button>
            </>
          )}
        </aside>

        <div className={styles.bottomBar}>
          {waiting ? (
            stop
          ) : (
            <>
              <div className={styles.barRow}>
                <TotalsStrip totals={totals} onOpen={() => setComparing(true)} />
                {use}
              </div>
              {writeButton("link", styles.tabletOnly)}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
