import screen from "../../_components/Screen.module.css";
import SkeletonLists from "./_components/SkeletonLists";
import styles from "./_components/ChoiceScreen.module.css";

export default function Loading() {
  return (
    <div className={screen.screen} aria-busy="true">
      <header className={screen.header}>
        <h1 className={screen.title}>Elegí un producto</h1>
      </header>
      <main className={styles.layout}>
        <div className={styles.content}>
          <SkeletonLists />
        </div>
      </main>
    </div>
  );
}
