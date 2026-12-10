import Link from "next/link";
import { initials } from "../_lib/format";
import screen from "./Screen.module.css";
import { Chart } from "../../dashboard/_components/icons";
import { Heart } from "../../favorites/_components/icons";

export default function HistoryHeader({ name }: { name: string }) {
  return (
    <header className={screen.header}>
      <h1 className={screen.title}>Mis listas</h1>
      <Link href="/dashboard" className={screen.iconButton} aria-label="Estadísticas">
        <Chart />
      </Link>
      <Link href="/favorites" className={screen.iconButton} aria-label="Favoritos">
        <Heart />
      </Link>
      <Link href="/profile" className={screen.avatar} aria-label="Perfil">
        {initials(name)}
      </Link>
    </header>
  );
}
