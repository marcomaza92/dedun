import { formatMoney, formatNumber, measurePrice, subtotal, total } from "../_lib/format";
import type { Item, Measure } from "../_lib/model";
import styles from "./ItemsTable.module.css";

type Props = {
  items: Item[];
  measures: Measure[];
  isSearching: (itemId: string) => boolean;
  onEdit: (item: Item) => void;
};

const NO_CATEGORY = "Sin categoría";

/** Categories in the order they first appear; products without one go last. */
function byCategory(items: Item[]): [string, Item[]][] {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(item.category);
    if (group) group.push(item);
    else groups.set(item.category, [item]);
  }
  return [...groups].sort(([a], [b]) => Number(a === "") - Number(b === ""));
}

/**
 * Three columns on a phone, five on wider screens. Built from grid rows with
 * table roles, because hiding real table columns breaks the category rows.
 */
export default function ItemsTable({ items, measures, isSearching, onEdit }: Props) {
  const groups = byCategory(items);
  const showCategories = groups.length > 1 || groups[0]?.[0] !== "";
  const measureNames = new Map(measures.map((measure) => [measure.id, measure.name]));

  return (
    <div className={styles.table} role="table" aria-label="Productos">
      <div className={`${styles.row} ${styles.head}`} role="row">
        <span role="columnheader">Producto</span>
        <span role="columnheader" className={styles.wide}>
          Medida
        </span>
        <span role="columnheader" className={styles.quantity}>
          Cant.
        </span>
        <span role="columnheader" className={`${styles.wide} ${styles.number}`}>
          Precio por medida
        </span>
        <span role="columnheader" className={styles.number}>
          <span className={styles.narrow}>Precio</span>
          <span className={styles.wide}>Subtotal</span>
        </span>
      </div>

      {groups.map(([category, group]) => (
        <div key={category} role="rowgroup">
          {showCategories && (
            <div className={styles.category} role="row">
              <span role="cell">{category || NO_CATEGORY}</span>
            </div>
          )}
          {group.map((item) => {
            const searching = isSearching(item.id) && item.unitPrice === null;
            const detail =
              measurePrice(item) ??
              (searching ? "Buscando en las tiendas…" : "Tocá para poner el precio");
            return (
              <div key={item.id} className={`${styles.row} ${styles.item}`} role="row">
                <span role="cell">
                  <button type="button" className={styles.name} onClick={() => onEdit(item)}>
                    {item.name}
                  </button>
                  <span className={`${styles.narrow} ${styles.detail}`}>{detail}</span>
                </span>
                <span role="cell" className={styles.wide}>
                  {(item.measureId && measureNames.get(item.measureId)) || "—"}
                </span>
                <span role="cell" className={styles.quantity}>
                  {formatNumber(item.quantity)}
                </span>
                <span
                  role="cell"
                  className={`${styles.wide} ${styles.number} ${item.unitPrice === null ? styles.missing : ""}`}
                >
                  {detail}
                </span>
                <span
                  role="cell"
                  className={`${styles.number} ${item.unitPrice === null ? styles.missing : styles.price}`}
                >
                  {item.unitPrice !== null
                    ? formatMoney(subtotal(item))
                    : searching
                      ? "Buscando…"
                      : "Sin precio"}
                </span>
              </div>
            );
          })}
        </div>
      ))}

      <div className={styles.total} role="row">
        <span role="cell">Total</span>
        <span role="cell">{formatMoney(total(items))}</span>
      </div>
    </div>
  );
}
