import screen from "../../_components/Screen.module.css";
import { ArrowLeft } from "../../_components/icons";
import header from "./_components/ScanScreen.module.css";
import styles from "./_components/ScanSkeleton.module.css";

export default function Loading() {
  return (
    <div className={screen.screen}>
      <header className={header.header}>
        <span className={screen.iconButton} aria-hidden="true">
          <ArrowLeft />
        </span>
        <h1 className={header.title}>Escanear</h1>
      </header>
      <main className={styles.skeleton} role="status" aria-label="Cargando tu lista">
        <span className={styles.strip} />
        <span className={styles.stage} />
      </main>
    </div>
  );
}
