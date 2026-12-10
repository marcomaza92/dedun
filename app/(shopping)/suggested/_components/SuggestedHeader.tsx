import Link from "next/link";
import screen from "../../lists/_components/Screen.module.css";
import { ArrowLeft } from "../../lists/_components/icons";
import { initials } from "../../lists/_lib/format";

type Props = {
  title: string;
  /** Leave it out while the name is still loading. */
  name?: string;
  onBack?: () => void;
};

export default function SuggestedHeader({ title, name, onBack }: Props) {
  return (
    <header className={screen.header}>
      {onBack && (
        <button
          type="button"
          className={`${screen.iconButton} ${screen.back}`}
          onClick={onBack}
          aria-label="Volver a la lista sugerida"
        >
          <ArrowLeft />
        </button>
      )}
      <h1 className={screen.title}>{title}</h1>
      {name !== undefined && (
        <Link href="/profile" className={screen.avatar} aria-label="Perfil">
          {initials(name)}
        </Link>
      )}
    </header>
  );
}
