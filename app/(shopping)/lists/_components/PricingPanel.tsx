import Link from "next/link";
import { missingMessage, pausedMessage, progressLabel } from "../_lib/pricing-copy";
import type { PricingView } from "../_lib/usePricing";
import styles from "./PricingPanel.module.css";

/** How the search in the stores is going. Hidden until it is first used. */
export default function PricingPanel({
  pricing,
  chooseHref,
  allChosen,
}: {
  pricing: PricingView;
  chooseHref: string;
  /** Nothing left to pick: every product was recognised or chosen. */
  allChosen: boolean;
}) {
  const { status, progress, reason, saved } = pricing;
  if (status === "idle") return null;

  return (
    <div className={styles.panel}>
      <p className={styles.count}>{progressLabel(progress)}</p>
      <progress
        className={styles.bar}
        max={progress.total}
        value={progress.done}
        aria-label="Avance de la búsqueda de precios"
      />
      <p className={styles.status} role="status">
        {status === "running" && "Buscando en Dino y Carrefour…"}
        {status === "paused" && pausedMessage(reason)}
        {status === "incomplete" && missingMessage(progress.total - progress.done)}
        {status === "complete" &&
          (allChosen
            ? "Listo: ya sabemos cuál comprar de cada uno."
            : "Listo: ya buscamos todo. Ahora elegí cuál comprar de cada uno.")}
      </p>
      {/* When complete, the main button leads there instead. */}
      {(status === "incomplete" || status === "paused") && progress.done > 0 && (
        <Link href={chooseHref} className={styles.choose}>
          Elegir los que ya tienen precio
        </Link>
      )}
      {!saved && (
        <p className={styles.status} role="alert">
          No pudimos guardar los resultados en este navegador: si recargás, se pierden.
        </p>
      )}
    </div>
  );
}
