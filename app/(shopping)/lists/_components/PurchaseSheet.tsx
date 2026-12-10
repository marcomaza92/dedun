"use client";

import { useState } from "react";
import { formatMoney, longDate, plural, today, total } from "../_lib/format";
import type { Item, Store } from "../_lib/model";
import { isPurchaseDate, STORE_OPTIONS } from "../_lib/purchase";
import Button from "./Button";
import DateField from "./DateField";
import form from "./Form.module.css";
import styles from "./PurchaseSheet.module.css";
import Sheet from "./Sheet";
import { AlertCircle, CheckCircle, Warning } from "./icons";

type Props = {
  /** The list as it will be saved, cart included. */
  items: Pick<Item, "quantity" | "unitPrice">[];
  /** Where the cart was scanned, if it was. */
  defaultStore?: Store;
  /** Resolves to false when nothing was saved. */
  onConfirm: (date: string, store: Store | null) => Promise<boolean>;
  onClose: () => void;
};

export default function PurchaseSheet({
  items,
  defaultStore = "dino",
  onConfirm,
  onClose,
}: Props) {
  const [now] = useState(today);
  const [date, setDate] = useState(now);
  const [store, setStore] = useState<Store | null>(defaultStore);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const validDate = isPurchaseDate(date, now);
  const withoutPrice = items.filter((item) => item.unitPrice === null).length;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validDate) return;
    setBusy(true);
    setFailed(false);
    // On success the editor closes this sheet.
    if (!(await onConfirm(date, store))) {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <Sheet title="¿Marcar como comprada?" onClose={onClose}>
      <form className={form.form} onSubmit={submit} noValidate>
        <p className={form.hint}>
          Guardamos una copia con estos precios en tu historial. Podés seguir editando la lista.
        </p>
        <div className={form.row}>
          <span className={form.label}>{plural(items.length, "producto", "productos")}</span>
          <span className={styles.total}>{formatMoney(total(items))}</span>
        </div>
        {withoutPrice > 0 && (
          <p className={styles.warning}>
            <Warning size={20} />
            {plural(withoutPrice, "producto se guarda", "productos se guardan")} sin precio.
          </p>
        )}

        <div className={form.field}>
          <span className={form.label} aria-hidden="true">
            Fecha de compra
          </span>
          <DateField
            variant="field"
            label="Fecha de compra"
            text={date === now ? `Hoy, ${longDate(date)}` : date ? longDate(date) : "Sin fecha"}
            value={date}
            max={now}
            invalid={!validDate}
            onChange={setDate}
          />
          {!validDate && (
            <span className={form.error} role="alert">
              <AlertCircle size={18} /> Elegí una fecha que no sea futura.
            </span>
          )}
        </div>

        <fieldset className={styles.stores}>
          <legend className={form.label}>¿Dónde compraste?</legend>
          <div className={styles.options}>
            {STORE_OPTIONS.map((option) => (
              <label key={option.label} className={styles.option}>
                <input
                  type="radio"
                  name="store"
                  className={styles.radio}
                  checked={store === option.value}
                  onChange={() => setStore(option.value)}
                />
                {store === option.value && <CheckCircle size={18} />}
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        {failed && (
          <p className={form.error} role="alert">
            <AlertCircle size={18} /> No pudimos guardar la compra. Intentá de nuevo.
          </p>
        )}

        <div className={form.actions}>
          <Button type="submit" variant="primary" disabled={busy || !validDate}>
            Sí, marcar como comprada
          </Button>
          <Button variant="link" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
