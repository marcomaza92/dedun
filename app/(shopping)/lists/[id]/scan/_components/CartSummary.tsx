import { cartTotal, type CartLine } from "../../../_lib/cart";
import { formatMoney } from "../../../_lib/format";
import { lineLabel } from "../_lib/copy";
import { Check } from "./icons";
import styles from "./CartSummary.module.css";

type Props = {
  cart: CartLine[];
  /** Products on the list. */
  listed: number;
};

/**
 * Always on screen: the running total and how much of the list is in the cart.
 * A strip on top on small screens, a card with every line on wide ones.
 */
export default function CartSummary({ cart, listed }: Props) {
  const picked = cart.filter((line) => line.itemId).length;
  const total = formatMoney(cartTotal(cart));
  const bar = (
    <progress
      className={styles.progress}
      max={Math.max(listed, 1)}
      value={picked}
      aria-label="Productos de la lista en el carrito"
    />
  );

  return (
    <>
      <section className={styles.strip} aria-label="Carrito">
        <p className={styles.count}>
          En el carrito: {picked} de {listed}
        </p>
        <p className={styles.stripTotal}>{total}</p>
        {bar}
      </section>

      <aside className={styles.panel} aria-label="Carrito">
        <p className={styles.label}>En el carrito</p>
        <p className={styles.total}>{total}</p>
        <p className={styles.muted}>
          {picked} de {listed} productos
        </p>
        {bar}
        {cart.length === 0 ? (
          <p className={styles.muted}>Todavía no agregaste nada.</p>
        ) : (
          <ul className={styles.lines}>
            {cart.map((line) => (
              <li key={line.id}>
                <Check size={18} />
                <span>{lineLabel(line.name, line.quantity)}</span>
                <strong>{formatMoney(line.quantity * line.unitPrice)}</strong>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </>
  );
}
