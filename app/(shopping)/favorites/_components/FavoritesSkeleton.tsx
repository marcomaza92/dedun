import Button from "../../lists/_components/Button";
import screen from "../../lists/_components/Screen.module.css";
import { Spinner } from "../../lists/_components/icons";
import FavoritesHeader from "./FavoritesHeader";
import styles from "./FavoritesSkeleton.module.css";
import view from "./FavoritesView.module.css";

export default function FavoritesSkeleton() {
  return (
    <div className={screen.screen}>
      <FavoritesHeader title="Favoritos" />
      <main className={`${view.page} ${styles.page}`} aria-busy="true">
        <p className={styles.status} role="status">
          <Spinner size={20} /> Buscando tus favoritos…
        </p>
        <div className={view.grid} aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((card) => (
            <div key={card} className={styles.card}>
              <span className={`${styles.bar} ${styles.name}`} />
              <span className={`${styles.bar} ${styles.price}`} />
              <span className={`${styles.bar} ${styles.detail}`} />
              <span className={`${styles.bar} ${styles.button}`} />
            </div>
          ))}
        </div>
      </main>
      <div className={view.footer}>
        <Button variant="primary" disabled>
          Ir a mis listas
        </Button>
      </div>
    </div>
  );
}
