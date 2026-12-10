import { Spinner } from "./icons";
import screen from "./Screen.module.css";
import styles from "./Skeleton.module.css";

export default function HistorySkeleton() {
  return (
    <div className={screen.screen}>
      <header className={screen.header}>
        <h1 className={screen.title}>Mis listas</h1>
      </header>
      <main className={styles.history} aria-busy="true">
        <div className={styles.column}>
          <p className={styles.status} role="status">
            <Spinner size={20} /> Buscando tus listas…
          </p>
          {[0, 1, 2].map((card) => (
            <div key={card} className={styles.card} aria-hidden="true">
              <span className={`${styles.bar} ${styles.title}`} />
              <span className={`${styles.bar} ${styles.line}`} />
              <span className={`${styles.bar} ${styles.short}`} />
            </div>
          ))}
        </div>
        <div className={`${styles.card} ${styles.wide}`} aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <span key={row} className={`${styles.bar} ${styles.full}`} />
          ))}
        </div>
      </main>
    </div>
  );
}
