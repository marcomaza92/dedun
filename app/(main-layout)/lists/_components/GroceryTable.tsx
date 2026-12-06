import { Fragment } from "react";
import { formatCurrency, grandTotal, personTotal } from "../_lib/totals";
import type { GroceryList, GroceryRow, Person } from "../_lib/types";
import controls from "./controls.module.css";
import styles from "./GroceryTable.module.css";

type Props = GroceryList & {
  onUpdateRow: (id: string, changes: Partial<GroceryRow>) => void;
  onRemoveRow: (id: string) => void;
};

// Highlights rows whose distributed quantity does not match the item quantity.
const distributionClass = (row: GroceryRow, people: Person[]) => {
  if (people.length === 0) return undefined;
  const distributed = people.reduce(
    (sum, person) => sum + (row.distribution[person.id] ?? 0),
    0,
  );
  if (distributed === row.quantity) return undefined;
  return distributed < row.quantity ? styles.under : styles.over;
};

const GroceryTable = ({ people, rows, onUpdateRow, onRemoveRow }: Props) => {
  const distributionColumns = people.length * 3;

  return (
    <div className={styles.scroller}>
      <table className={styles.table}>
        <thead>
          <tr className={styles.groups}>
            <th colSpan={5}>Producto</th>
            {people.length > 0 && (
              <th colSpan={distributionColumns} className={styles.divided}>
                Reparto
              </th>
            )}
            <th />
          </tr>
          <tr className={styles.columns}>
            <th>Nombre</th>
            <th>Categoría</th>
            <th className={styles.number}>Cantidad</th>
            <th className={styles.number}>Precio unitario</th>
            <th className={styles.number}>Subtotal</th>
            {people.map((person) => (
              <Fragment key={person.id}>
                <th className={styles.divided}>{person.name}</th>
                <th className={styles.number}>Cantidad</th>
                <th className={styles.number}>Subtotal</th>
              </Fragment>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={6 + distributionColumns} className={styles.empty}>
                Sin productos — importá un CSV o agregá filas a mano
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.id} className={distributionClass(row, people)}>
              <td className={styles.nameCell}>
                <textarea
                  className={`${styles.field} ${styles.name}`}
                  aria-label="Nombre"
                  value={row.name}
                  maxLength={80}
                  rows={2}
                  onChange={(event) =>
                    onUpdateRow(row.id, { name: event.target.value })
                  }
                />
              </td>
              <td>
                <input
                  className={styles.field}
                  aria-label="Categoría"
                  value={row.category}
                  onChange={(event) =>
                    onUpdateRow(row.id, { category: event.target.value })
                  }
                />
              </td>
              <td className={styles.number}>
                <input
                  className={`${styles.field} ${styles.quantity}`}
                  aria-label="Cantidad"
                  type="number"
                  value={row.quantity}
                  onChange={(event) =>
                    onUpdateRow(row.id, {
                      quantity: Number(event.target.value),
                    })
                  }
                />
              </td>
              <td className={styles.number}>
                <input
                  className={`${styles.field} ${styles.price}`}
                  aria-label="Precio unitario"
                  type="number"
                  value={row.unitPrice}
                  onChange={(event) =>
                    onUpdateRow(row.id, {
                      unitPrice: Number(event.target.value),
                    })
                  }
                />
              </td>
              <td className={styles.amount}>
                {formatCurrency(row.quantity * row.unitPrice)}
              </td>
              {people.map((person) => {
                const quantity = row.distribution[person.id] ?? 0;
                return (
                  <Fragment key={person.id}>
                    <td className={`${styles.divided} ${controls.label}`}>
                      {person.name}
                    </td>
                    <td className={styles.number}>
                      <input
                        className={`${styles.field} ${styles.quantity}`}
                        aria-label={`Cantidad de ${person.name}`}
                        type="number"
                        value={quantity}
                        onChange={(event) =>
                          onUpdateRow(row.id, {
                            distribution: {
                              ...row.distribution,
                              [person.id]: Number(event.target.value),
                            },
                          })
                        }
                      />
                    </td>
                    <td className={styles.amount}>
                      {formatCurrency(quantity * row.unitPrice)}
                    </td>
                  </Fragment>
                );
              })}
              <td>
                <button
                  className={controls.remove}
                  aria-label="Quitar fila"
                  onClick={() => onRemoveRow(row.id)}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr>
              <td colSpan={4} className={controls.label}>
                Total
              </td>
              <td className={styles.amount}>
                {formatCurrency(grandTotal(rows))}
              </td>
              {people.map((person) => (
                <Fragment key={person.id}>
                  <td className={styles.divided} />
                  <td />
                  <td className={styles.amount}>
                    {formatCurrency(personTotal(rows, person.id))}
                  </td>
                </Fragment>
              ))}
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
};

export default GroceryTable;
