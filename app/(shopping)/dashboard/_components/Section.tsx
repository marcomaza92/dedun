import styles from "./Section.module.css";

type Props = {
  id: string;
  title: string;
  /** Left out when the block has nothing to show yet. */
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
};

/** One block of the dashboard. Each decides for itself whether it has data. */
export default function Section({ id, title, subtitle, className, children }: Props) {
  return (
    <section
      className={[styles.section, className].filter(Boolean).join(" ")}
      aria-labelledby={`${id}-heading`}
    >
      <div>
        <h2 id={`${id}-heading`} className={styles.title}>
          {title}
        </h2>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}
