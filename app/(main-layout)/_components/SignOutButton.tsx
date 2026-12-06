import { signOut } from "@/lib/auth/actions";
import styles from "./SignOutButton.module.css";

export default function SignOutButton() {
  return (
    <form action={signOut}>
      <button type="submit" className={styles.button}>
        Salir
      </button>
    </form>
  );
}
