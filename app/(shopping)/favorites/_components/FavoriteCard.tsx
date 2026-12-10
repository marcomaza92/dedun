import { useId } from "react";
import { formatMoney, formatUnitPrice, plural } from "../../lists/_lib/format";
import { STORE_NAMES } from "../../lists/[id]/choose/_components/StoreName";
import type { FavoriteProduct, FavoriteState } from "../_lib/model";
import styles from "./FavoriteCard.module.css";
import { Check, Eye, EyeOff, Pin, Store } from "./icons";

type Props = {
  product: FavoriteProduct;
  onChange: (to: FavoriteState) => void;
};

export default function FavoriteCard({ product, onChange }: Props) {
  const nameId = useId();
  const { name, offer, lists, state } = product;

  return (
    <article className={styles.card} aria-labelledby={nameId}>
      <h3 id={nameId} className={styles.name}>
        {name}
      </h3>
      {offer ? (
        <>
          <p className={styles.priceRow}>
            <span className={styles.price}>{formatMoney(offer.price)}</span>
            <span className={styles.store}>
              <Store size={16} /> {STORE_NAMES[offer.store]}
            </span>
          </p>
          {offer.unitPrice && <p className={styles.detail}>{formatUnitPrice(offer.unitPrice)}</p>}
        </>
      ) : (
        <p className={styles.detail}>Sin precio por ahora</p>
      )}
      <p className={styles.detail}>
        {state === "hidden"
          ? "No aparece en tus favoritos"
          : lists === 0
            ? "No está en ninguna lista"
            : `Elegido en ${plural(lists, "lista", "listas")}`}
      </p>
      {state === "hidden" ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.button} ${styles.show}`}
            aria-describedby={nameId}
            onClick={() => onChange("none")}
          >
            <Eye size={20} /> Volver a mostrar
          </button>
        </div>
      ) : (
        <div className={`${styles.actions} ${styles.two}`}>
          <button
            type="button"
            className={`${styles.button} ${state === "pinned" ? styles.pinned : styles.pin}`}
            aria-describedby={nameId}
            onClick={() => onChange(state === "pinned" ? "none" : "pinned")}
          >
            {state === "pinned" ? (
              <>
                <Check size={20} /> Fijado
              </>
            ) : (
              <>
                <Pin size={20} /> Fijar
              </>
            )}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.hide}`}
            aria-describedby={nameId}
            onClick={() => onChange("hidden")}
          >
            <EyeOff size={20} /> Ocultar
          </button>
        </div>
      )}
    </article>
  );
}
