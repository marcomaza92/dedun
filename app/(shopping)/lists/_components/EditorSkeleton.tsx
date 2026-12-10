import Link from "next/link";
import { ArrowLeft, Spinner } from "./icons";
import screen from "./Screen.module.css";
import styles from "./Skeleton.module.css";

export default function EditorSkeleton() {
  return (
    <div className={screen.screen}>
      <header className={screen.header}>
        <Link href="/lists" className={`${screen.iconButton} ${screen.back}`} aria-label="Volver a tus listas">
          <ArrowLeft />
        </Link>
        <span className={`${styles.bar} ${styles.heading}`} aria-hidden="true" />
      </header>
      <main className={styles.editor} aria-busy="true">
        <p className={styles.status} role="status">
          <Spinner size={20} /> Abriendo tu lista…
        </p>
        <div className={styles.table} aria-hidden="true">
          <div className={styles.tableHead} />
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className={styles.tableRow}>
              <span className={styles.bar} />
              <span className={styles.bar} />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
