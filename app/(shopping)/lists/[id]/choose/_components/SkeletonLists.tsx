import styles from "./SkeletonLists.module.css";

/** Where the two lists will be. On a phone, two cards are enough. */
export default function SkeletonLists() {
  return (
    <div className={styles.columns} aria-hidden="true">
      {["Populares", "Más baratos"].map((title) => (
        <div key={title} className={styles.column}>
          <p className={styles.title}>{title}</p>
          {[0, 1, 2, 3].map((at) => (
            <div key={at} className={styles.card}>
              <span className={styles.picture} />
              <span className={styles.lines}>
                <span className={styles.name} />
                <span className={styles.line} />
                <span className={styles.price} />
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
