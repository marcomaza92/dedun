import Button from "../../lists/_components/Button";
import screen from "../../lists/_components/Screen.module.css";
import { Spinner } from "../../lists/_components/icons";
import frame from "./DashboardFrame.module.css";
import DashboardHeader from "./DashboardHeader";
import styles from "./DashboardSkeleton.module.css";
import Section from "./Section";

function Placeholder({ rows }: { rows: number }) {
  return (
    <div className={styles.card} aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className={styles.row}>
          <span className={`${styles.bar} ${styles.name}`} />
          <span className={`${styles.bar} ${styles.detail}`} />
          <span className={`${styles.bar} ${styles.chip}`} />
        </div>
      ))}
    </div>
  );
}

export default function DashboardSkeleton() {
  return (
    <div className={screen.screen}>
      <DashboardHeader />
      <main className={`${frame.page} ${styles.page}`} aria-busy="true">
        <p className={styles.status} role="status">
          <Spinner size={20} /> Calculando tus estadísticas…
        </p>
        <Section id="prices" className={frame.prices} title="Cómo cambiaron tus precios">
          <Placeholder rows={5} />
        </Section>
        {/* A narrow screen shows what comes second in its one column; a wide one, in its two. */}
        <Section
          id="spending"
          className={`${frame.spending} ${styles.narrowOnly}`}
          title="En qué gastás más"
        >
          <Placeholder rows={3} />
        </Section>
        <Section
          id="tips"
          className={`${frame.tips} ${styles.wideOnly}`}
          title="Para gastar menos la próxima"
        >
          <Placeholder rows={5} />
        </Section>
      </main>
      <div className={frame.footer}>
        <Button variant="primary" disabled>
          Ir a mis listas
        </Button>
      </div>
    </div>
  );
}
