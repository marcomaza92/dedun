import { Spinner } from "../../../_components/icons";
import styles from "./LookingUp.module.css";

export default function LookingUp({ barcode }: { barcode: string }) {
  return (
    <div className={styles.area}>
      <div className={styles.card} role="status">
        <span className={styles.spinner}>
          <Spinner size={44} />
        </span>
        <p className={styles.title}>Buscando el producto…</p>
        <p className={styles.code}>Código {barcode}</p>
        <span className={styles.bar} aria-hidden="true" />
        <span className={`${styles.bar} ${styles.short}`} aria-hidden="true" />
      </div>
    </div>
  );
}
