import EmptyState from "@/app/_components/EmptyState";
import styles from "./Empty.module.css";
import { ListPlus } from "./icons";

export default function ListNotFound() {
  return (
    <div className={styles.empty}>
      <EmptyState
        icon={<ListPlus />}
        title="No encontramos esta lista"
        description="Puede que la hayas borrado desde otro dispositivo."
        action={{ label: "Ir a mis listas", href: "/lists" }}
      />
    </div>
  );
}
