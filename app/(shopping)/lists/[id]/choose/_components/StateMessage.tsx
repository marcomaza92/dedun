import styles from "./StateMessage.module.css";

type Props = {
  icon: React.ReactNode;
  title: string;
  description: string;
};

/**
 * A search that did not work out: it failed or was paused. "Nothing found" is
 * the shared EmptyState instead (PTS section 13 keeps the two apart).
 */
export default function StateMessage({ icon, title, description }: Props) {
  return (
    <div className={styles.message} role="alert">
      <div className={styles.circle} aria-hidden="true">
        {icon}
      </div>
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.description}>{description}</p>
    </div>
  );
}
