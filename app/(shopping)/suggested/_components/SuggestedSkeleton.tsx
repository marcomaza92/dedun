import Button from "../../lists/_components/Button";
import screen from "../../lists/_components/Screen.module.css";
import { Spinner } from "../../lists/_components/icons";
import Footer from "./Footer";
import SuggestedHeader from "./SuggestedHeader";
import styles from "./SuggestedSkeleton.module.css";

export default function SuggestedSkeleton() {
  return (
    <div className={screen.screen}>
      <SuggestedHeader title="Lista sugerida" />
      <main className={styles.page} aria-busy="true">
        <p className={styles.status} role="status">
          <Spinner size={20} /> Armando tu lista sugerida…
        </p>
        <div className={styles.grid} aria-hidden="true">
          {[0, 1, 2, 3].map((card) => (
            <div key={card} className={styles.card}>
              <span className={`${styles.bar} ${styles.name}`} />
              <span className={`${styles.bar} ${styles.line}`} />
              <span className={`${styles.bar} ${styles.shortLine}`} />
              <div className={styles.controls}>
                <span className={`${styles.pill} ${styles.stepper}`} />
                <span className={`${styles.pill} ${styles.remove}`} />
              </div>
            </div>
          ))}
        </div>
      </main>
      <Footer>
        <Button variant="primary" disabled>
          Crear lista
        </Button>
      </Footer>
    </div>
  );
}
