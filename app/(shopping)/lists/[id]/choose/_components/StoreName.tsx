import type { StoreId } from "@/lib/stores/types";
import styles from "./StoreName.module.css";

export const STORE_NAMES: Record<StoreId, string> = { dino: "Dino", carrefour: "Carrefour" };

/** The store's initial in its colour, with its name. */
export default function StoreName({ store }: { store: StoreId }) {
  return (
    <span className={styles.store}>
      <span className={`${styles.initial} ${styles[store]}`} aria-hidden="true">
        {STORE_NAMES[store].charAt(0)}
      </span>
      {STORE_NAMES[store]}
    </span>
  );
}
