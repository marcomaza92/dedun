"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import Button from "../../../_components/Button";
import ListNotFound from "../../../_components/ListNotFound";
import screen from "../../../_components/Screen.module.css";
import { AlertCircle, ArrowLeft, CheckCircle } from "../../../_components/icons";
import type { Store } from "../../../_lib/model";
import * as actions from "../_lib/actions";
import { savedMessage, STORE_NAMES } from "../_lib/copy";
import { draftFor, toEntry, type Draft, type DraftErrors } from "../_lib/draft";
import { isScanStore } from "../_lib/entry";
import { isWeighed } from "../_lib/match";
import type { CartChange, Lookup, SaveCartResult, ScanData } from "../_lib/model";
import Banner from "./Banner";
import CameraView, { type CameraProblem } from "./CameraView";
import CartSummary from "./CartSummary";
import CodeForm from "./CodeForm";
import LookingUp from "./LookingUp";
import ProductForm from "./ProductForm";
import StoreChoice from "./StoreChoice";
import { CameraOff, ChevronDown, StoreFront, VideoOff } from "./icons";
import styles from "./ScanScreen.module.css";

type View =
  | { type: "camera" }
  | { type: "typing" }
  | { type: "looking"; barcode: string }
  | { type: "product"; draft: Draft };

/** Asked once per device; the header changes it. */
const STORE_KEY = "dedun:scan-store";
const FORM = "scan-form";

function savedStore(): Store | null {
  try {
    const value = window.localStorage.getItem(STORE_KEY);
    return isScanStore(value) ? value : null;
  } catch {
    return null;
  }
}

/** The cart as it is right after a save, before the server is asked again. */
function applied(data: ScanData, { line, previous, addedItem }: CartChange): ScanData {
  return {
    items: addedItem ? [...data.items, addedItem] : data.items,
    cart: previous
      ? data.cart.map((other) => (other.id === line.id ? line : other))
      : [...data.cart, line],
  };
}

export default function ScanScreen({ listId, initial }: { listId: string; initial: ScanData }) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ["scan", listId], [listId]);
  const { data } = useQuery({
    queryKey,
    queryFn: () => actions.fetchScanData(listId),
    initialData: initial,
  });
  // `undefined` until the browser's choice has been read.
  const [store, setStore] = useState<Store | null>();
  const [choosing, setChoosing] = useState(false);
  const [view, setView] = useState<View>({ type: "camera" });
  const [cameraProblem, setCameraProblem] = useState<CameraProblem | null>(null);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saved, setSaved] = useState<CartChange | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoFailed, setUndoFailed] = useState(false);
  const [lastCode, setLastCode] = useState<string | null>(null);
  /** Bumped to forget a lookup that was cancelled or overtaken. */
  const lookup = useRef(0);

  useEffect(() => setStore(savedStore()), []);

  // `null` means the list was deleted somewhere else while this was open.
  if (!data) return <ListNotFound />;

  const toCamera = () => {
    lookup.current += 1;
    setView({ type: "camera" });
  };

  const show = (draft: Draft) => {
    setErrors({});
    setSaveFailed(false);
    setView({ type: "product", draft });
  };

  const scan = async (barcode: string, at: Store) => {
    const request = ++lookup.current;
    setSaved(null);
    setLastCode(barcode);
    const current = () => queryClient.getQueryData<ScanData>(queryKey) ?? data;
    if (isWeighed(barcode)) return show(draftFor(barcode, null, current(), at));

    setView({ type: "looking", barcode });
    const result = await actions
      .lookUpBarcode(barcode, at)
      .catch((): Lookup => ({ status: "failed" }));
    if (request === lookup.current) show(draftFor(barcode, result, current(), at));
  };

  const chooseStore = (next: Store) => {
    try {
      window.localStorage.setItem(STORE_KEY, next);
    } catch {
      // Private mode: it is asked again next time.
    }
    setStore(next);
    setChoosing(false);
    // What is on screen quotes the other store's prices.
    if (next !== store && view.type === "looking") void scan(view.barcode, next);
    if (next !== store && view.type === "product") void scan(view.draft.barcode, next);
  };

  const save = async (draft: Draft, at: Store) => {
    const parsed = toEntry(draft, data, at);
    if ("errors" in parsed) return setErrors(parsed.errors);
    setErrors({});
    setSaving(true);
    const result = await actions
      .saveToCart(listId, parsed.entry)
      .catch((): SaveCartResult => ({ status: "failed" }));
    setSaving(false);
    if (result.status === "failed") return setSaveFailed(true);

    // A fetch still on its way back would not have this line.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<ScanData | null>(queryKey, (old) => old && applied(old, result));
    void queryClient.invalidateQueries({ queryKey });
    setSaved(result);
    setUndoFailed(false);
    toCamera();
  };

  const undo = async (change: CartChange) => {
    setUndoing(true);
    const undone = await actions.undoCartChange(listId, change).catch(() => false);
    if (undone) {
      await queryClient.invalidateQueries({ queryKey });
      setSaved(null);
      setLastCode(null);
    }
    setUndoFailed(!undone);
    setUndoing(false);
  };

  const ready = store !== undefined;
  const asking = ready && (store === null || choosing);
  const scanning = ready && !asking;

  return (
    <div className={screen.screen}>
      <header className={styles.header}>
        <Link
          href={`/lists/${listId}`}
          className={screen.iconButton}
          aria-label="Volver a la lista"
        >
          <ArrowLeft />
        </Link>
        <h1 className={styles.title}>Escanear</h1>
        {scanning && store && (
          <button
            type="button"
            className={styles.store}
            aria-label={`${STORE_NAMES[store]}: cambiar de súper`}
            onClick={() => setChoosing(true)}
          >
            <StoreFront size={20} />
            {STORE_NAMES[store]}
            <ChevronDown size={20} />
          </button>
        )}
      </header>

      <main className={styles.layout}>
        <CartSummary cart={data.cart} listed={data.items.length} />

        <div className={styles.content}>
          {asking && (
            <>
              <StoreChoice id={FORM} current={store ?? null} onChoose={chooseStore} />
              <div className={styles.actions}>
                <Button type="submit" form={FORM} variant="primary">
                  Empezar a escanear
                </Button>
              </div>
            </>
          )}

          {scanning && store && view.type === "camera" && (
            <>
              {saved && (
                <Banner
                  tone="success"
                  icon={<CheckCircle />}
                  action={{ label: "Deshacer", onClick: () => void undo(saved), disabled: undoing }}
                >
                  {savedMessage(saved)}
                </Banner>
              )}
              {undoFailed && (
                <Banner tone="error" icon={<AlertCircle />}>
                  No pudimos deshacerlo. Intentá de nuevo.
                </Banner>
              )}
              {cameraProblem ? (
                <div className={styles.problem}>
                  {cameraProblem === "denied" ? (
                    <EmptyState
                      icon={<CameraOff />}
                      title="No podemos usar la cámara"
                      description="Permitila en los ajustes del navegador, o escribí el código a mano."
                    />
                  ) : (
                    <EmptyState
                      icon={<VideoOff />}
                      title="No encontramos una cámara"
                      description="Escribí los números que están debajo del código de barras."
                    />
                  )}
                </div>
              ) : (
                <>
                  {data.cart.length === 0 && !saved && (
                    <p className={styles.empty}>
                      Tu carrito está vacío. Escaneá el primer producto.
                    </p>
                  )}
                  <CameraView
                    ignore={lastCode}
                    onCode={(code) => void scan(code, store)}
                    onProblem={setCameraProblem}
                  />
                </>
              )}
              <div className={styles.actions}>
                <Button variant="primary" onClick={() => setView({ type: "typing" })}>
                  Escribir el código
                </Button>
                {cameraProblem === "denied" && (
                  <Button variant="link" onClick={() => setCameraProblem(null)}>
                    Probar de nuevo
                  </Button>
                )}
              </div>
            </>
          )}

          {scanning && store && view.type === "typing" && (
            <>
              <CodeForm id={FORM} onSubmit={(code) => void scan(code, store)} />
              <div className={styles.actions}>
                <Button type="submit" form={FORM} variant="primary">
                  Buscar producto
                </Button>
                <Button
                  variant="link"
                  onClick={() => {
                    // Ask for the camera again: the permission may have changed.
                    setCameraProblem(null);
                    toCamera();
                  }}
                >
                  Usar la cámara
                </Button>
              </div>
            </>
          )}

          {scanning && view.type === "looking" && (
            <>
              <LookingUp barcode={view.barcode} />
              <div className={styles.actions}>
                <Button variant="primary" disabled>
                  Buscando…
                </Button>
                <Button variant="link" onClick={toCamera}>
                  Cancelar
                </Button>
              </div>
            </>
          )}

          {scanning && store && view.type === "product" && (
            <>
              <ProductForm
                id={FORM}
                draft={view.draft}
                data={data}
                errors={errors}
                saveFailed={saveFailed}
                onChange={(change) =>
                  setView({ type: "product", draft: { ...view.draft, ...change } })
                }
                onSubmit={() => {
                  if (!saving) void save(view.draft, store);
                }}
              />
              <div className={styles.actions}>
                <Button type="submit" form={FORM} variant="primary" disabled={saving}>
                  {saving ? "Guardando…" : saveFailed ? "Reintentar" : "Poner en el carrito"}
                </Button>
                <Button variant="link" disabled={saving} onClick={toCamera}>
                  Escanear otro
                </Button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
