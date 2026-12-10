import Link from "next/link";
import { DEFAULT_REDIRECT } from "@/lib/auth/paths";
import { ArrowLeftIcon } from "./icons";
import styles from "./ProfileHeader.module.css";

export default function ProfileHeader() {
  return (
    <header className={styles.header}>
      <Link href={DEFAULT_REDIRECT} className={styles.back} aria-label="Volver a tus listas">
        <ArrowLeftIcon className={styles.icon} />
      </Link>
      <h1 className={styles.title}>Tu perfil</h1>
    </header>
  );
}
