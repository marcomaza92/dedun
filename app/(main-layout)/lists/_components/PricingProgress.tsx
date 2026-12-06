import type { PricingView } from "../_lib/usePricing";
import { missingMessage, pausedMessage, progressLabel } from "../_lib/pricing-copy";
import controls from "./controls.module.css";
import styles from "./PricingProgress.module.css";

type Props = {
  pricing: PricingView;
};

const PricingProgress = ({ pricing }: Props) => {
  const { status, progress, reason, saved } = pricing;
  const missing = progress.total - progress.done;
  const started = progress.done + progress.failed > 0;

  return (
    <div className={styles.panel}>
      <div className={styles.actions}>
        {status === "running" ? (
          <button className={controls.button} onClick={pricing.cancel}>
            Pausar
          </button>
        ) : (
          <button
            className={controls.primary}
            onClick={pricing.start}
            disabled={progress.total === 0 || status === "complete"}
          >
            {started ? "Seguir buscando precios" : "Buscar precios"}
          </button>
        )}
        {progress.total > 0 && (
          <span className={styles.count}>{progressLabel(progress)}</span>
        )}
      </div>

      {(status === "running" || started) && progress.total > 0 && (
        <progress
          className={styles.bar}
          max={progress.total}
          value={progress.done}
          aria-label="Avance de la búsqueda de precios"
        />
      )}

      <p className={styles.status} role="status">
        {status === "running" &&
          `Buscando en Dino y Carrefour… tanda ${Math.min(progress.batch + 1, progress.batches)} de ${progress.batches}`}
        {status === "paused" && pausedMessage(reason)}
        {status === "incomplete" && missingMessage(missing)}
        {status === "complete" && "Listo: todos los productos tienen precio."}
      </p>
      {!saved && (
        <p className={styles.warning} role="alert">
          No pudimos guardar los resultados en este navegador: si recargás, se pierden.
        </p>
      )}
    </div>
  );
};

export default PricingProgress;
