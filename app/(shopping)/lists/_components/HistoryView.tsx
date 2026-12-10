"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import EmptyState from "@/app/_components/EmptyState";
import { createList, fetchHistory } from "../_lib/actions";
import { editedLabel, formatMoney, longDate, plural, shortDate } from "../_lib/format";
import type { History, PurchaseSummary } from "../_lib/model";
import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import emptyStyles from "./Empty.module.css";
import styles from "./HistoryView.module.css";
import ImportArchive from "./ImportArchive";
import Notice from "./Notice";
import { Basket, CheckCircle, ChevronRight } from "./icons";

const purchaseName = (purchase: PurchaseSummary) =>
  purchase.name ?? `Compra del ${shortDate(purchase.purchasedAt)}`;

export default function HistoryView({ initial }: { initial: History }) {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ["history"],
    queryFn: () => fetchHistory(),
    initialData: initial,
  });
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [imported, setImported] = useState(0);
  const queryClient = useQueryClient();

  const onImported = (count: number) => {
    setImported(count);
    void queryClient.invalidateQueries({ queryKey: ["history"] });
  };

  const create = async () => {
    // The empty state's button cannot be disabled, so ignore a second click.
    if (creating) return;
    setCreating(true);
    setFailed(false);
    const id = await createList().catch(() => null);
    if (id) {
      router.push(`/lists/${id}`);
    } else {
      setCreating(false);
      setFailed(true);
    }
  };

  const error = failed && (
    <ErrorBanner title="No pudimos crear la lista">Revisá tu conexión e intentá de nuevo.</ErrorBanner>
  );
  const createButton = (
    <Button variant="primary" onClick={create} disabled={creating}>
      Crear una lista
    </Button>
  );

  if (data.active.length === 0 && data.purchases.length === 0) {
    return (
      <div className={emptyStyles.empty}>
        {error}
        <EmptyState
          icon={<Basket />}
          title="Todavía no hay listas"
          description="Tu historial de compras va a aparecer acá."
          action={{ label: "Crear una lista", onClick: create }}
        />
        <ImportArchive onImported={onImported} />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {(error || imported > 0) && (
        <div className={styles.error}>
          {error}
          {imported > 0 && (
            <Notice>Importaste {plural(imported, "compra", "compras")}.</Notice>
          )}
        </div>
      )}

      <section className={styles.active} aria-labelledby="active-heading">
        <h2 id="active-heading" className={styles.heading}>
          En curso
        </h2>
        {data.active.length === 0 ? (
          <p className={styles.none}>No tenés listas en curso.</p>
        ) : (
          <ul className={styles.cards}>
            {data.active.map((list) => (
              <li key={list.id}>
                <Link href={`/lists/${list.id}`} className={styles.card}>
                  <span className={styles.details}>
                    <span className={styles.name}>{list.name}</span>
                    <span className={styles.meta}>
                      {plural(list.itemCount, "producto", "productos")} ·{" "}
                      {editedLabel(list.editedAt)}
                    </span>
                    <span className={styles.total}>{formatMoney(list.total)}</span>
                  </span>
                  <ChevronRight />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.create}>{createButton}</div>

      <div className={styles.past}>
        {data.purchases.length > 0 && (
          <Link href="/suggested" className={styles.card}>
            <span className={styles.details}>
              <span className={styles.name}>Lista sugerida</span>
              <span className={styles.meta}>Lo que te toca comprar el mes que viene</span>
            </span>
            <ChevronRight />
          </Link>
        )}
        {data.purchases.length > 0 && (
          <section aria-labelledby="purchases-heading">
            <h2 id="purchases-heading" className={styles.heading}>
              Compradas
            </h2>
            <ul className={`${styles.cards} ${styles.narrowOnly}`}>
              {data.purchases.map((purchase) => {
                const content = (
                  <>
                    <span className={styles.details}>
                      <span className={styles.name}>{purchaseName(purchase)}</span>
                      <span className={styles.bought}>
                        <CheckCircle size={16} /> Comprada el {shortDate(purchase.purchasedAt)}
                      </span>
                      <span className={styles.total}>{formatMoney(purchase.total)}</span>
                    </span>
                    {purchase.listId && <ChevronRight />}
                  </>
                );
                return (
                  <li key={purchase.id}>
                    {purchase.listId ? (
                      <Link href={`/lists/${purchase.listId}`} className={styles.card}>
                        {content}
                      </Link>
                    ) : (
                      <div className={styles.card}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Lista</th>
                  <th scope="col">Fecha de compra</th>
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td>
                      {purchase.listId ? (
                        <Link href={`/lists/${purchase.listId}`}>{purchaseName(purchase)}</Link>
                      ) : (
                        purchaseName(purchase)
                      )}
                    </td>
                    <td>{longDate(purchase.purchasedAt)}</td>
                    <td>{formatMoney(purchase.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <div className={styles.import}>
          <ImportArchive onImported={onImported} />
        </div>
      </div>
    </div>
  );
}
