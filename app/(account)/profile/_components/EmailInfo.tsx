import { LockIcon } from "./icons";
import styles from "./EmailInfo.module.css";

/** Read only: the address belongs to the Google account. */
export default function EmailInfo({ email }: { email: string }) {
  return (
    <div className={styles.info}>
      <p className={styles.label}>Email</p>
      <p className={styles.value}>
        <LockIcon className={styles.icon} />
        <span className={styles.address}>{email}</span>
      </p>
      <p className={styles.help}>Viene de Google y no se cambia acá.</p>
    </div>
  );
}
