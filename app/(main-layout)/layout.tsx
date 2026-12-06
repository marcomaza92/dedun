import Link from "next/link";
import SignOutButton from "./_components/SignOutButton";
import styles from "./layout.module.css";

const MainLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <>
      <header className={styles.header}>
        <ul>
          <li>
            <Link href="/">Inicio</Link>
          </li>
          <li>
            <Link href="/lists">Listas</Link>
          </li>
          <li>
            <Link href="/dashboard">Panel</Link>
          </li>
          <li>
            <Link href="/about">Acerca de</Link>
          </li>
        </ul>
        <SignOutButton />
      </header>
      <main>{children}</main>
      <footer>
        <p>Hecho con amor por Marco Maza</p>
      </footer>
    </>
  );
};

export default MainLayout;
