"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import { refreshRemembered } from "../[id]/choose/_lib/refresh";
import * as actions from "../_lib/actions";
import { withCart } from "../_lib/cart";
import { itemsToCsv, rowsFromCsv } from "../_lib/csv-items";
import { downloadFile } from "../_lib/download";
import { applyMyChanges } from "../_lib/fields";
import { formatMoney, plural, total } from "../_lib/format";
import type { Item, ItemFields, ListDetail, SaveItemResult, Store } from "../_lib/model";
import { usePricing } from "../_lib/usePricing";
import AddProduct from "./AddProduct";
import Button from "./Button";
import buttonStyles from "./Button.module.css";
import ConflictView, { type Conflict } from "./ConflictView";
import DeleteListSheet from "./DeleteListSheet";
import ErrorBanner from "./ErrorBanner";
import ItemSheet, { type SaveOutcome } from "./ItemSheet";
import ItemsTable from "./ItemsTable";
import styles from "./ListEditor.module.css";
import ListMenu from "./ListMenu";
import ListNotFound from "./ListNotFound";
import Notice from "./Notice";
import PeopleSheet from "./PeopleSheet";
import PricingPanel from "./PricingPanel";
import PurchaseSheet from "./PurchaseSheet";
import RenameSheet from "./RenameSheet";
import screen from "./Screen.module.css";
import Split from "./Split";
import emptyStyles from "./Empty.module.css";
import { ArrowLeft, Download, ListPlus, More, ScanBarcode, Upload, Users } from "./icons";

type OpenSheet =
  | { type: "item"; item: Item | null }
  | { type: "people" | "menu" | "rename" | "delete" | "purchase" };

const SAVE_FAILED = "No pudimos guardar. Revisá tu conexión e intentá de nuevo.";

const defaultMeasure = (detail: ListDetail) =>
  detail.measures.find((measure) => measure.name === "Unidad")?.id ?? null;

export default function ListEditor({ initial }: { initial: ListDetail }) {
  const listId = initial.list.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ["list", listId], [listId]);
  const { data } = useQuery({
    queryKey,
    queryFn: () => actions.fetchList(listId),
    initialData: initial,
  });
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [resolving, setResolving] = useState(false);
  const [problem, setProblem] = useState("");
  const [recorded, setRecorded] = useState(false);
  const csvInput = useRef<HTMLInputElement>(null);

  const items = useMemo(() => data?.list.items ?? [], [data]);
  const pricingItems = useMemo(() => items.map(({ id, name }) => ({ id, name })), [items]);
  const pricing = usePricing(listId, pricingItems);

  // `null` means the list was deleted somewhere else while this was open.
  if (!data) return <ListNotFound />;
  const { list, people, measures, cart } = data;
  const searching = pricing.status === "running";
  const close = () => setSheet(null);

  const reload = () => queryClient.invalidateQueries({ queryKey });

  /** Shows a saved product at once, with the version the next save must name. */
  const put = (item: Item) =>
    queryClient.setQueryData<ListDetail | null>(queryKey, (detail) => {
      if (!detail) return detail;
      const exists = detail.list.items.some((other) => other.id === item.id);
      const next = exists
        ? detail.list.items.map((other) => (other.id === item.id ? item : other))
        : [...detail.list.items, item];
      return { ...detail, list: { ...detail.list, items: next } };
    });

  const saveItem = async (base: Item | null, fields: ItemFields): Promise<SaveOutcome> => {
    const result: SaveItemResult = await (
      base ? actions.updateItem(base.id, base.version, fields) : actions.addItem(listId, fields)
    ).catch(() => ({ status: "failed" as const }));

    if (result.status === "failed") return { error: SAVE_FAILED, version: result.version };
    if (result.status === "saved") put(result.item);
    // Only an update can conflict, so there is a base.
    else if (base) setConflict({ base, mine: fields, current: result.current });
    close();
    void reload();
    return {};
  };

  const removeItem = async (item: Item): Promise<SaveOutcome> => {
    const result = await actions
      .removeItem(item.id, item.version)
      .catch(() => ({ status: "failed" as const }));
    if (result.status === "failed") {
      return { error: "No pudimos quitar el producto. Intentá de nuevo." };
    }
    if (result.status === "conflict") {
      setConflict({ base: item, mine: null, current: result.current });
    }
    close();
    await reload();
    return {};
  };

  const quickAdd = async (name: string) => {
    const outcome = await saveItem(null, {
      name,
      category: "",
      quantity: 1,
      unitPrice: null,
      measureId: defaultMeasure(data),
      split: {},
    });
    setProblem(outcome.error ?? "");
    return !outcome.error;
  };

  const showUpdated = async () => {
    setResolving(true);
    await reload();
    setResolving(false);
    setConflict(null);
  };

  /** The user saw both versions and chose theirs. Still checked against the latest. */
  const saveAnyway = async () => {
    if (!conflict) return;
    const { base, mine, current } = conflict;
    setResolving(true);
    setProblem("");
    try {
      let next: Conflict | null = null;
      let failed = false;
      if (mine === null) {
        if (current) {
          const result = await actions.removeItem(current.id, current.version);
          if (result.status === "conflict") next = { base, mine, current: result.current };
          failed = result.status === "failed";
        }
      } else {
        const result = current
          ? await actions.updateItem(
              current.id,
              current.version,
              applyMyChanges(current, base, mine),
            )
          : // They removed it: put it back with the user's version.
            await actions.addItem(listId, mine);
        if (result.status === "conflict") next = { base, mine, current: result.current };
        if (result.status === "failed") {
          failed = true;
          if (current && result.version) {
            next = { base, mine, current: { ...current, version: result.version } };
          }
        }
      }
      await reload();
      if (failed) {
        setProblem(SAVE_FAILED);
        if (next) setConflict(next);
      } else {
        setConflict(next);
      }
    } catch {
      setProblem(SAVE_FAILED);
    } finally {
      setResolving(false);
    }
  };

  const addPerson = async (name: string): Promise<string | null> => {
    const result = await actions.addPerson(name).catch(() => "failed" as const);
    if (result === "duplicate") return "Ya agregaste a alguien con ese nombre.";
    if (result === "failed") return "No pudimos agregar a la persona. Intentá de nuevo.";
    await reload();
    return null;
  };

  const removePerson = async (id: string): Promise<string | null> => {
    const removed = await actions.removePerson(id).catch(() => false);
    if (!removed) return "No pudimos quitar a la persona. Intentá de nuevo.";
    await reload();
    return null;
  };

  const importCsv = async (file: File) => {
    close();
    setProblem("");
    const rows = rowsFromCsv(await file.text());
    if (!rows) {
      setProblem(
        "No encontramos productos en ese archivo. Tiene que tener las columnas name, category, quantity y unit price.",
      );
      return;
    }
    const imported = await actions.importItems(listId, rows).catch(() => false);
    if (!imported) {
      setProblem(
        `No pudimos importar ${plural(rows.length, "producto", "productos")}. El máximo por archivo es 500.`,
      );
    }
    await reload();
  };

  const recordPurchase = async (date: string, store: Store | null) => {
    const saved = await actions.recordPurchase(listId, date, store).catch(() => false);
    if (saved) {
      close();
      setRecorded(true);
      // The cart is empty now.
      void reload();
    }
    return saved;
  };

  /** Asks again first, so the confirmation shows what is stored right now. */
  const openPurchase = () => {
    setRecorded(false);
    void reload();
    setSheet({ type: "purchase" });
  };

  const exportCsv = () => {
    close();
    downloadFile(itemsToCsv(items, people), `${list.name}.csv`, "text/csv");
  };

  const pickCsv = () => csvInput.current?.click();

  const chooseHref = `/lists/${listId}/choose`;

  /** Products already known get their price at once; the rest are searched for. */
  const priceList = () => {
    pricing.start();
    void refreshRemembered(
      listId,
      items.map((item) => item.id),
    ).then(reload);
  };

  const allChosen = items.every((item) => item.matched);

  // Once everything is priced, the next step is choosing.
  const priceButton = searching ? (
    <Button variant="secondary" onClick={pricing.cancel}>
      Pausar la búsqueda
    </Button>
  ) : pricing.status === "complete" || (allChosen && pricing.status !== "idle") ? (
    <Link href={chooseHref} className={`${buttonStyles.button} ${buttonStyles.primary}`}>
      {allChosen ? "Ver totales por tienda" : "Elegir productos"}
    </Link>
  ) : (
    <Button variant="primary" onClick={priceList}>
      {pricing.status === "paused" || pricing.status === "incomplete"
        ? "Seguir buscando precios"
        : "Poner precio a la lista"}
    </Button>
  );

  const scanButton = (
    <Link
      href={`/lists/${listId}/scan`}
      className={`${buttonStyles.button} ${buttonStyles.secondary} ${styles.scan}`}
    >
      <ScanBarcode size={20} /> Escanear
    </Link>
  );

  // Not offered mid-search: the prices are about to change.
  const purchaseButton = !searching && (
    <Button variant="secondary" className={styles.purchase} onClick={openPurchase}>
      Marcar como comprada
    </Button>
  );

  const withoutPrice = items.filter((item) => item.unitPrice === null).length;
  const stillSearching = pricing.progress.total - pricing.progress.done;

  return (
    <div className={screen.screen}>
      <header className={screen.header}>
        <Link
          href="/lists"
          className={`${screen.iconButton} ${screen.back}`}
          aria-label="Volver a tus listas"
        >
          <ArrowLeft />
        </Link>
        <h1 className={screen.title}>{list.name}</h1>
        <button
          type="button"
          className={screen.iconButton}
          aria-label="Personas"
          onClick={() => setSheet({ type: "people" })}
        >
          <Users />
        </button>
        <button
          type="button"
          className={screen.iconButton}
          aria-label="Más opciones"
          onClick={() => setSheet({ type: "menu" })}
        >
          <More />
        </button>
      </header>

      <input
        ref={csvInput}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Allow selecting the same file again.
          event.target.value = "";
          if (file) void importCsv(file);
        }}
      />

      {conflict ? (
        <main className={screen.screen}>
          <ConflictView
            conflict={conflict}
            people={people}
            measures={measures}
            busy={resolving}
            problem={problem}
            onShowUpdated={showUpdated}
            onSaveAnyway={saveAnyway}
          />
        </main>
      ) : items.length === 0 ? (
        <main className={emptyStyles.empty}>
          {problem && <ErrorBanner title="Algo salió mal">{problem}</ErrorBanner>}
          <EmptyState
            icon={<ListPlus />}
            title="Tu lista está vacía"
            description="Anotá lo que necesitás comprar y después le ponemos precio."
            action={{
              label: "Agregar un producto",
              onClick: () => setSheet({ type: "item", item: null }),
            }}
          />
          <Button variant="link" onClick={pickCsv}>
            <Upload size={20} /> Importar CSV
          </Button>
        </main>
      ) : (
        <main className={styles.layout}>
          <div className={styles.content}>
            {problem && <ErrorBanner title="Algo salió mal">{problem}</ErrorBanner>}
            {recorded && (
              <Notice>
                Guardamos la compra en tu historial. <Link href="/lists">Ver historial</Link>
              </Notice>
            )}
            <PricingPanel pricing={pricing} chooseHref={chooseHref} allChosen={allChosen} />
            {!searching && <AddProduct onAdd={quickAdd} />}
            <ItemsTable
              items={items}
              measures={measures}
              isSearching={(id) => searching && !pricing.results.has(id)}
              onEdit={(item) => setSheet({ type: "item", item })}
            />
            {people.length > 0 && (
              <div className={styles.splitRow}>
                <Split items={items} people={people} layout="row" />
              </div>
            )}
          </div>

          <aside className={styles.summary} aria-label="Resumen">
            <div>
              <p className={styles.label}>Total estimado</p>
              <p className={styles.total}>
                {formatMoney(total(items))}
              </p>
              <p className={styles.note}>
                {searching
                  ? `Todavía faltan ${plural(stillSearching, "producto", "productos")}.`
                  : withoutPrice > 0 &&
                    `${plural(withoutPrice, "producto", "productos")} sin precio.`}
              </p>
            </div>
            {people.length > 0 && <Split items={items} people={people} layout="column" />}
            {priceButton}
            {scanButton}
            {purchaseButton}
            {!searching && (
              <div className={styles.files}>
                <Button variant="link" onClick={pickCsv}>
                  <Upload size={20} /> Importar CSV
                </Button>
                <Button variant="link" onClick={exportCsv}>
                  <Download size={20} /> Exportar CSV
                </Button>
              </div>
            )}
          </aside>

          <div className={styles.bottomBar}>
            {priceButton}
            {scanButton}
            {purchaseButton}
          </div>
        </main>
      )}

      {sheet?.type === "item" && (
        <ItemSheet
          item={sheet.item}
          defaultMeasureId={defaultMeasure(data)}
          people={people}
          measures={measures}
          onSave={saveItem}
          onRemove={removeItem}
          onAddPerson={addPerson}
          onClose={close}
        />
      )}
      {sheet?.type === "people" && (
        <PeopleSheet
          items={items}
          people={people}
          onAdd={addPerson}
          onRemove={removePerson}
          onClose={close}
        />
      )}
      {sheet?.type === "menu" && (
        <ListMenu
          hasItems={items.length > 0}
          onRename={() => setSheet({ type: "rename" })}
          onImport={pickCsv}
          onExport={exportCsv}
          onDelete={() => setSheet({ type: "delete" })}
          onClose={close}
        />
      )}
      {sheet?.type === "rename" && (
        <RenameSheet
          name={list.name}
          version={list.version}
          onSaved={() => {
            close();
            void reload();
          }}
          onRename={(version, name) =>
            actions.renameList(listId, version, name).catch(() => ({ status: "failed" as const }))
          }
          onClose={close}
        />
      )}
      {sheet?.type === "purchase" && (
        <PurchaseSheet
          items={withCart(items, cart)}
          defaultStore={cart.at(-1)?.store}
          onConfirm={recordPurchase}
          onClose={close}
        />
      )}
      {sheet?.type === "delete" && (
        <DeleteListSheet
          name={list.name}
          onDelete={async () => {
            const deleted = await actions.deleteList(listId).catch(() => false);
            if (deleted) router.push("/lists");
            return deleted;
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
