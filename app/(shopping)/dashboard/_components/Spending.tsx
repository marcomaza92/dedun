import { formatMoney, formatUnitPrice } from "../../lists/_lib/format";
import type { Spending as Data } from "../_lib/model";
import styles from "./Spending.module.css";

/** Drawn as SVG so the width is an attribute, not an inline style. */
function Bar({ share }: { share: number }) {
  return (
    <svg className={styles.bar} aria-hidden="true" focusable="false">
      <rect className={styles.track} width="100%" height="100%" rx="4" />
      <rect className={styles.fill} width={`${(share * 100).toFixed(1)}%`} height="100%" rx="4" />
    </svg>
  );
}

function Card({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <article className={styles.card} aria-labelledby={id}>
      <h3 id={id} className={styles.title}>
        {title}
      </h3>
      {children}
    </article>
  );
}

export default function Spending({ products, categories, perKilo }: Data) {
  return (
    <div className={styles.cards}>
      <Card id="spending-products" title="Productos">
        <ol className={styles.rows}>
          {products.map((product) => (
            <li key={product.key} className={styles.product}>
              <span className={styles.name}>{product.name}</span>
              <span className={styles.amount}>{formatMoney(product.total)}</span>
            </li>
          ))}
        </ol>
      </Card>
      <Card id="spending-categories" title="Categorías">
        <ol className={styles.rows}>
          {categories.map((category) => (
            <li key={category.name} className={styles.category}>
              <span className={styles.name}>{category.name}</span>
              <span className={styles.amount}>{formatMoney(category.total)}</span>
              <Bar share={category.share} />
            </li>
          ))}
        </ol>
      </Card>
      <Card id="spending-per-kilo" title="Precio más alto por kilo">
        {perKilo.length === 0 ? (
          <p className={styles.none}>Ninguna de tus compras dice cuánto pesa.</p>
        ) : (
          <ol className={styles.rows}>
            {perKilo.map((product) => (
              <li key={product.key} className={styles.stacked}>
                <span className={styles.name}>{product.name}</span>
                <span className={styles.amount}>
                  {formatUnitPrice({ price: product.price, per: "kg" })}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
