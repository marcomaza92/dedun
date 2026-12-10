import { plural } from "../../../_lib/format";
import styles from "./ChoiceProgress.module.css";

/** How many products of the list already have a choice. */
export default function ChoiceProgress({ chosen, count }: { chosen: number; count: number }) {
  const label = `Elegiste ${chosen} de ${plural(count, "producto", "productos")}`;
  return (
    <div className={styles.progress}>
      <p className={styles.label}>{label}</p>
      <progress className={styles.bar} max={count} value={chosen} aria-label={label} />
    </div>
  );
}
