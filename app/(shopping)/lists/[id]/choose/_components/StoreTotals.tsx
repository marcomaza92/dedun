import { STORE_IDS, type StoreId } from "@/lib/stores/types";
import { formatMoney, plural } from "../../../_lib/format";
import type { Basket } from "../_lib/choices";
import StoreName, { STORE_NAMES } from "./StoreName";
import styles from "./StoreTotals.module.css";

type Props = {
  totals: Record<StoreId, Basket>;
  chosen: number;
  count: number;
};

const missingNote = ({ missing }: Basket) =>
  missing.length > 0 ? `Sin ${plural(missing.length, "producto", "productos")}` : null;

/** Desktop side panel. While searching there is nothing to add up yet. */
export function TotalsPanel({ totals, chosen, count, searching }: Props & { searching?: boolean }) {
  return (
    <>
      <h2 className={styles.title}>Totales por tienda</h2>
      <p className={styles.note}>
        Lo que llevás elegido: {chosen} de {plural(count, "producto", "productos")}.
      </p>
      <dl className={styles.rows}>
        {STORE_IDS.map((store) => (
          <div key={store} className={styles.row}>
            <dt>
              <StoreName store={store} />
            </dt>
            <dd>
              {searching ? (
                <span className={styles.note}>Buscando…</span>
              ) : (
                <>
                  <span className={styles.amount}>{formatMoney(totals[store].total)}</span>
                  <span className={styles.missing}>{missingNote(totals[store])}</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The same figures in one strip, above the main button on smaller screens. Opens the comparison. */
export function TotalsStrip({ totals, onOpen }: Pick<Props, "totals"> & { onOpen: () => void }) {
  return (
    <div className={styles.stripBox}>
      <button
        type="button"
        className={styles.open}
        aria-label="Ver totales por tienda"
        onClick={onOpen}
      />
      <dl className={styles.strip} aria-label="Totales por tienda">
        {STORE_IDS.map((store, at) => (
          <div key={store}>
            <dt className={styles.stripLabel}>
              {STORE_NAMES[store]}
              {at === 0 && ", hasta ahora"}
            </dt>
            <dd>
              <span className={styles.stripAmount}>{formatMoney(totals[store].total)}</span>
              <span className={styles.missing}>{missingNote(totals[store])}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
