import { CheckCircle } from "./icons";
import styles from "./Notice.module.css";

/** Says that something worked. */
export default function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.notice} role="status">
      <CheckCircle />
      <p>{children}</p>
    </div>
  );
}
