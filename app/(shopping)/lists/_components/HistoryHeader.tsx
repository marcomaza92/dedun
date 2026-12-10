import Link from "next/link";
import { initials } from "../_lib/format";
import screen from "./Screen.module.css";

export default function HistoryHeader({ name }: { name: string }) {
  return (
    <header className={screen.header}>
      <h1 className={screen.title}>Mis listas</h1>
      <Link href="/profile" className={screen.avatar} aria-label="Perfil">
        {initials(name)}
      </Link>
    </header>
  );
}
