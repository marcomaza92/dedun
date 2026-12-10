import styles from "./Footer.module.css";

/** The screen's one primary action, fixed at the bottom. */
export default function Footer({ children }: { children: React.ReactNode }) {
  return <div className={styles.footer}>{children}</div>;
}
