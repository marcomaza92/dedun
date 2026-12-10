import Link from "next/link";
import screen from "../../lists/_components/Screen.module.css";
import { initials } from "../../lists/_lib/format";

/** `name` is left out while it is still loading. */
export default function DashboardHeader({ name }: { name?: string }) {
  return (
    <header className={screen.header}>
      <h1 className={screen.title}>Estadísticas</h1>
      {name !== undefined && (
        <Link href="/profile" className={screen.avatar} aria-label="Perfil">
          {initials(name)}
        </Link>
      )}
    </header>
  );
}
