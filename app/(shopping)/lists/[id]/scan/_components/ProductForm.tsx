import { useId } from "react";
import { parseSizeFromName, pricePerBaseUnit } from "@/lib/measures";
import form from "../../../_components/Form.module.css";
import Stepper from "../../../_components/Stepper";
import { AlertCircle } from "../../../_components/icons";
import { ITEM_NAME_MAX, parsePrice } from "../../../_lib/fields";
import { formatUnitPrice } from "../../../_lib/format";
import type { Draft, DraftErrors } from "../_lib/draft";
import { itemNamed, suggestions } from "../_lib/match";
import type { ScanData } from "../_lib/model";
import Banner from "./Banner";
import PriceField from "./PriceField";
import { Check, Info, ListChecks, Scale, SearchX } from "./icons";
import styles from "./ProductForm.module.css";

type Props = {
  /** The footer's button submits this form. */
  id: string;
  draft: Draft;
  data: ScanData;
  errors: DraftErrors;
  saveFailed: boolean;
  onChange: (change: Partial<Draft>) => void;
  onSubmit: () => void;
};

/** What was scanned: confirm it, or type what nobody knows. */
export default function ProductForm({
  id,
  draft,
  data,
  errors,
  saveFailed,
  onChange,
  onSubmit,
}: Props) {
  const nameId = useId();
  const errorId = `${nameId}-error`;
  const onList = data.items.some((item) => item.id === draft.itemId);
  const price = parsePrice(draft.price);
  const perUnit =
    typeof price === "number" ? pricePerBaseUnit(price, parseSizeFromName(draft.name)) : null;
  const picked = itemNamed(data.items, draft.name);

  const nameField = (label: string) => (
    <div className={form.field}>
      <label className={form.label} htmlFor={nameId}>
        {label}
      </label>
      <input
        id={nameId}
        className={form.input}
        value={draft.name}
        maxLength={ITEM_NAME_MAX}
        autoComplete="off"
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? errorId : undefined}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      {errors.name && (
        <p className={form.error} role="alert" id={errorId}>
          <AlertCircle size={18} /> {errors.name}
        </p>
      )}
    </div>
  );

  const quantity = (
    <div className={styles.quantity}>
      <span className={form.label} aria-hidden="true">
        Cantidad
      </span>
      <div className={styles.stepper}>
        <Stepper
          label="Cantidad"
          value={draft.quantity}
          min={Math.min(1, draft.quantity)}
          onChange={(value) => onChange({ quantity: value })}
        />
      </div>
    </div>
  );

  return (
    <form
      id={id}
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {saveFailed && (
        <Banner tone="error" icon={<AlertCircle />}>
          No pudimos guardarlo. Revisá tu conexión: tus datos siguen acá.
        </Banner>
      )}

      {draft.kind === "known" && (
        <>
          {!saveFailed && (
            <p className={`${styles.chip} ${onList ? styles.listed : styles.unlisted}`}>
              {onList ? <ListChecks size={18} /> : <Info size={18} />}
              {onList ? "Está en tu lista" : "No está en tu lista"}
            </p>
          )}
          <h2 className={styles.name}>{draft.name}</h2>
          {!saveFailed && <p className={form.hint}>{draft.hint}</p>}
        </>
      )}

      {draft.kind === "unknown" && (
        <>
          {!saveFailed &&
            (draft.lookupFailed ? (
              <Banner tone="error" icon={<AlertCircle />}>
                No pudimos buscar el código {draft.barcode}. Escribí el nombre y el precio.
              </Banner>
            ) : (
              <Banner tone="warning" icon={<SearchX />}>
                No encontramos el código {draft.barcode}. Escribí el nombre y el precio.
              </Banner>
            ))}
          {nameField("Nombre del producto")}
        </>
      )}

      {draft.kind === "weighed" && (
        <>
          {!saveFailed && (
            <Banner tone="info" icon={<Scale />}>
              Es un producto por peso. Mirá la etiqueta de la balanza.
            </Banner>
          )}
          {nameField("¿Qué es?")}
          <div className={styles.suggestions} role="group" aria-label="De tu lista">
            {suggestions(data.items, data.cart, draft.name).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={picked?.id === item.id}
                onClick={() => onChange({ name: item.name })}
              >
                {picked?.id === item.id && <Check size={18} />}
                {item.name}
              </button>
            ))}
          </div>
        </>
      )}

      <PriceField
        label={draft.kind === "weighed" ? "Precio de la etiqueta" : "Precio en góndola"}
        value={draft.price}
        onChange={(value) => onChange({ price: value })}
        error={errors.price}
        helper={
          draft.kind === "weighed"
            ? "El total que figura en la etiqueta."
            : perUnit && formatUnitPrice(perUnit)
        }
      />

      {draft.kind !== "weighed" && quantity}

      {draft.kind === "known" && !onList && !draft.inCart && (
        <label className={styles.add}>
          <input
            type="checkbox"
            checked={draft.addToList}
            onChange={(event) => onChange({ addToList: event.target.checked })}
          />
          Agregarlo también a mi lista
        </label>
      )}
    </form>
  );
}
