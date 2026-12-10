import Link from "next/link";
import styles from "./EmptyState.module.css";

type Action = { label: string } & ({ onClick: () => void } | { href: string });

type Props = {
  /** A decorative line icon; the component sizes it. */
  icon: React.ReactNode;
  title: string;
  description: string;
  /** The next step. Leave it out when there is nothing to do but wait. */
  action?: Action;
};

/**
 * DESIGN.md empty state, shared by every data-driven view (PTS section 13).
 * Only for "there is nothing here yet": loading and failed requests need their
 * own states. An `onClick` action needs a client component as the caller.
 */
export default function EmptyState({ icon, title, description, action }: Props) {
  return (
    <div className={styles.emptyState}>
      <div className={styles.circle} aria-hidden="true">
        {icon}
      </div>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.description}>{description}</p>
      {action &&
        ("href" in action ? (
          <Link href={action.href} className={styles.action}>
            {action.label}
          </Link>
        ) : (
          <button type="button" onClick={action.onClick} className={styles.action}>
            {action.label}
          </button>
        ))}
    </div>
  );
}
