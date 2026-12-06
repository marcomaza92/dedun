import { formatCurrency, grandTotal, personTotal } from "../_lib/totals";
import type { GroceryList } from "../_lib/types";
import controls from "./controls.module.css";
import styles from "./Summary.module.css";

const Summary = ({ people, rows }: GroceryList) => (
  <div className={styles.summary}>
    <div className={styles.card}>
      <p className={controls.label}>Total</p>
      <p className={styles.amount}>{formatCurrency(grandTotal(rows))}</p>
      <p className={controls.label}>Todos los productos</p>
    </div>
    {people.map((person) => (
      <div key={person.id} className={`${styles.card} ${styles.person}`}>
        <p className={controls.label}>{person.name}</p>
        <p className={styles.amount}>
          {formatCurrency(personTotal(rows, person.id))}
        </p>
        <p className={controls.label}>Parte</p>
      </div>
    ))}
    {people.length === 0 && (
      <p className={`${controls.label} ${styles.empty}`}>
        Agregá personas para ver los totales de cada una
      </p>
    )}
  </div>
);

export default Summary;
