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
            <th colSpan={5}>Item</th>
            {people.length > 0 && (
              <th colSpan={distributionColumns} className={styles.divided}>
                Distribution
              </th>
            )}
            <th />
          </tr>
          <tr className={styles.columns}>
            <th>Name</th>
            <th>Category</th>
            <th className={styles.number}>Quantity</th>
            <th className={styles.number}>Unit price</th>
            <th className={styles.number}>Sub-total price</th>
            {people.map((person) => (
              <Fragment key={person.id}>
                <th className={styles.divided}>{person.name}</th>
                <th className={styles.number}>Quantity</th>
                <th className={styles.number}>Sub-total price</th>
              </Fragment>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={6 + distributionColumns} className={styles.empty}>
                No items — import a CSV or add rows manually
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.id} className={distributionClass(row, people)}>
              <td className={styles.nameCell}>
                <textarea
                  className={`${styles.field} ${styles.name}`}
                  aria-label="Name"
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
                  aria-label="Category"
                  value={row.category}
                  onChange={(event) =>
                    onUpdateRow(row.id, { category: event.target.value })
                  }
                />
              </td>
              <td className={styles.number}>
                <input
                  className={`${styles.field} ${styles.quantity}`}
                  aria-label="Quantity"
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
                  aria-label="Unit price"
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
                        aria-label={`${person.name} quantity`}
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
                  aria-label="Remove row"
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
