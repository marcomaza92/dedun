import { signOut } from "@/lib/auth/actions";
import { LogOutIcon } from "./icons";
import styles from "./SignOutButton.module.css";

export default function SignOutButton() {
  return (
    <form action={signOut} className={styles.form}>
      <button type="submit" className={styles.button}>
        <LogOutIcon />
        Cerrar sesión
      </button>
    </form>
  );
}
