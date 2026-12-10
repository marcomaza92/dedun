import { AlertCircle } from "./icons";
import styles from "./ErrorBanner.module.css";

export default function ErrorBanner({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.banner} role="alert">
      <AlertCircle />
      <div>
        <p className={styles.title}>{title}</p>
        <p>{children}</p>
      </div>
    </div>
  );
}
