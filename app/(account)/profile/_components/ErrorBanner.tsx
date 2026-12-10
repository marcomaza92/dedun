import { AlertIcon } from "./icons";
import styles from "./ErrorBanner.module.css";

type Props = { title: string; text: string; className?: string };

export default function ErrorBanner({ title, text, className }: Props) {
  return (
    <div role="alert" className={[styles.banner, className].filter(Boolean).join(" ")}>
      <AlertIcon className={styles.icon} />
      <div>
        <p className={styles.title}>{title}</p>
        <p className={styles.text}>{text}</p>
      </div>
    </div>
  );
}
