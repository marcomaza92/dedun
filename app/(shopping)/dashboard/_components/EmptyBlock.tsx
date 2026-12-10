import EmptyState from "@/app/_components/EmptyState";
import styles from "./EmptyBlock.module.css";

type Props = { icon: React.ReactNode; title: string; description: string };

/**
 * The shared empty state, outlined so it reads as one block among others. The
 * next step is the screen's own "Ir a mis listas" button.
 */
export default function EmptyBlock(props: Props) {
  return (
    <div className={styles.block}>
      <EmptyState {...props} />
    </div>
  );
}
