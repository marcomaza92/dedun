import type { StoreId } from "@/lib/stores/types";
import { formatMoney } from "../../lists/_lib/format";
import { Minus } from "../../lists/_components/icons";
import type { PriceChange, PriceChanges as Data } from "../_lib/model";
import styles from "./PriceChanges.module.css";
import { ArrowDown, ArrowUp } from "./icons";
import { STORE_NAMES } from "./stores";

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** An arrow and words, so colour is never the only signal. */
function Change({ before, now }: Pick<PriceChange, "before" | "now">) {
  if (before === now) {
    return (
      <span className={`${styles.chip} ${styles.same}`}>
        <Minus size={16} /> Sin cambios
      </span>
    );
  }
  const up = now > before;
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  return (
    <span className={`${styles.chip} ${up ? styles.up : styles.down}`}>
      {up ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
      {up ? "Subió" : "Bajó"} {percent === 0 ? "menos de 1" : percent} %
    </span>
  );
}

const store = (id: StoreId) => STORE_NAMES[id];

/** Cards on a phone, a table where there is room for both months side by side. */
export default function PriceChanges({ rows, month, previousMonth }: Data) {
  return (
    <>
      <ul className={styles.list}>
        {rows.map((row) => (
          <li key={row.productId} className={styles.item}>
            <span className={styles.name}>{row.name}</span>
            <span className={styles.line}>
              <span className={styles.price}>{formatMoney(row.now)}</span>
              <Change before={row.before} now={row.now} />
            </span>
            <span className={styles.before}>
              Antes {formatMoney(row.before)} · {store(row.store)}
            </span>
          </li>
        ))}
      </ul>
      <div className={styles.frame}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col">Súper</th>
              <th scope="col" className={styles.number}>
                {capitalized(previousMonth)}
              </th>
              <th scope="col" className={styles.number}>
                {capitalized(month)}
              </th>
              <th scope="col" className={styles.number}>
                Cambio
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.productId}>
                <th scope="row" className={styles.name}>
                  {row.name}
                </th>
                <td className={styles.muted}>{store(row.store)}</td>
                <td className={`${styles.number} ${styles.muted}`}>{formatMoney(row.before)}</td>
                <td className={`${styles.number} ${styles.current}`}>{formatMoney(row.now)}</td>
                <td className={styles.number}>
                  <Change before={row.before} now={row.now} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
