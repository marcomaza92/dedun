"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchImportedKeys, importPurchase } from "../_lib/actions";
import { formatMoney, longDate, plural, subtotal, today } from "../_lib/format";
import type { PurchaseImport } from "../_lib/model";
import { isPurchaseDate } from "../_lib/purchase";
import Button from "./Button";
import DateField from "./DateField";
import ErrorBanner from "./ErrorBanner";
import form from "./Form.module.css";
import styles from "./ImportSheet.module.css";
import Sheet from "./Sheet";
import { CheckCircle, Upload } from "./icons";

type Props = {
  sessions: PurchaseImport[];
  /** Where they came from: a file name, or "este navegador". */
  source: string;
  onPickFile: () => void;
  /** Called after each attempt, with how many sessions it saved. */
  onSaved: (count: number) => void;
  /** Closes the preview: by hand, or once everything chosen was saved. */
  onClose: () => void;
};

const totalOf = (session: PurchaseImport) =>
  session.lines.reduce((sum, line) => sum + subtotal(line), 0);

/** The preview before importing: choose sessions and confirm their dates. */
export default function ImportSheet({
  sessions,
  source,
  onPickFile,
  onSaved,
  onClose,
}: Props) {
  const imported = useQuery({ queryKey: ["imported-keys"], queryFn: () => fetchImportedKeys() });
  const [now] = useState(today);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [dates, setDates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);

  const done = new Set(imported.data);
  const dateOf = (session: PurchaseImport) => dates[session.key] ?? session.date;
  const chosen = sessions.filter((s) => !done.has(s.key) && !skipped.has(s.key));
  const badDate = chosen.some((session) => !isPurchaseDate(dateOf(session), now));
  const allImported = sessions.every((session) => done.has(session.key));

  const toggle = (key: string) =>
    setSkipped((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const submit = async () => {
    setBusy(true);
    setFailures(0);
    let saved = 0;
    let failed = 0;
    for (const session of chosen) {
      const result = await importPurchase({ ...session, date: dateOf(session) }).catch(
        () => "failed" as const,
      );
      if (result === "failed") failed++;
      else saved++;
    }
    onSaved(saved);
    if (failed === 0) return onClose();
    await imported.refetch();
    setFailures(failed);
    setBusy(false);
  };

  return (
    <Sheet
      title={
        <>
          Importar archivo<span className={styles.wide}> anterior</span>
        </>
      }
      onClose={onClose}
      className={styles.sheet}
    >
      {imported.isPending ? (
        <p className={form.hint} role="status">
          Revisando tu historial…
        </p>
      ) : imported.isError ? (
        <div className={form.form}>
          <ErrorBanner title="No pudimos revisar tu historial">
            Revisá tu conexión e intentá de nuevo.
          </ErrorBanner>
          <Button variant="primary" onClick={() => imported.refetch()}>
            Intentar de nuevo
          </Button>
        </div>
      ) : (
        <div className={styles.body}>
          <p className={form.hint}>
            Encontramos {plural(sessions.length, "sesión", "sesiones")} en {source}. Revisá las
            fechas: se guardan como compras.
          </p>

          <ul className={styles.sessions}>
            {sessions.map((session) =>
              done.has(session.key) ? (
                <li key={session.key} className={styles.done}>
                  <CheckCircle />
                  <span className={styles.details}>
                    <span className={styles.name}>{session.name}</span>
                    <span className={styles.meta}>Ya estaba importada</span>
                  </span>
                </li>
              ) : (
                <li key={session.key} className={styles.session}>
                  <label className={styles.choice}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={!skipped.has(session.key)}
                      disabled={busy}
                      onChange={() => toggle(session.key)}
                    />
                    <span className={styles.details}>
                      <span className={styles.name}>{session.name}</span>
                      <span className={styles.meta}>
                        {plural(session.lines.length, "producto", "productos")} ·{" "}
                        {formatMoney(totalOf(session))}
                      </span>
                    </span>
                  </label>
                  <DateField
                    variant="button"
                    label={`Fecha de compra de ${session.name}`}
                    text={
                      dateOf(session) ? `Comprada el ${longDate(dateOf(session))}` : "Sin fecha"
                    }
                    value={dateOf(session)}
                    max={now}
                    invalid={!isPurchaseDate(dateOf(session), now)}
                    onChange={(date) =>
                      setDates((current) => ({ ...current, [session.key]: date }))
                    }
                  />
                </li>
              ),
            )}
          </ul>

          <div className={styles.footer}>
            {badDate && (
              <p className={form.error} role="alert">
                Elegí fechas que no sean futuras.
              </p>
            )}
            {failures > 0 && (
              <ErrorBanner
                title={`No pudimos importar ${plural(failures, "sesión", "sesiones")}`}
              >
                Revisá tu conexión e intentá de nuevo.
              </ErrorBanner>
            )}
            {allImported ? (
              <Button variant="primary" onClick={onClose}>
                Listo
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={submit}
                disabled={busy || badDate || chosen.length === 0}
              >
                {busy ? "Importando…" : `Importar ${plural(chosen.length, "sesión", "sesiones")}`}
              </Button>
            )}
            <Button variant="link" onClick={onPickFile} disabled={busy}>
              <Upload size={20} /> Elegir otro archivo
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
