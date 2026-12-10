import EmptyState from "@/app/_components/EmptyState";
import { downloadFile } from "../_lib/download";
import { deleteSession, type SessionHistory } from "../_lib/sessions";
import type { GrocerySession } from "../_lib/types";
import BasketIcon from "./BasketIcon";
import controls from "./controls.module.css";
import styles from "./SessionArchive.module.css";

type Props = {
  history: SessionHistory;
  /** A list is being edited, so there is no need to invite creating one. */
  hasDraft: boolean;
  onCreate: () => void;
  onLoad: (session: GrocerySession) => void;
};

const exportJson = (data: unknown, name: string) =>
  downloadFile(
    JSON.stringify(data, null, 2),
    `${name.replace(/\s+/g, "-").toLowerCase()}.json`,
    "application/json",
  );

const SessionArchive = ({ history, hasDraft, onCreate, onLoad }: Props) => {
  if (history === "loading") {
    return (
      <p className={styles.loading} role="status">
        Buscando tus listas…
      </p>
    );
  }

  if (history === "error") {
    return (
      <div className={styles.error} role="alert">
        <p className={styles.errorTitle}>No pudimos cargar tus listas</p>
        <p>No se puede leer lo que está guardado en este navegador.</p>
      </div>
    );
  }

  if (history.length === 0) {
    if (hasDraft) return null;
    return (
      <EmptyState
        icon={<BasketIcon />}
        title="Todavía no hay listas"
        description="Tu historial de compras va a aparecer acá."
        action={{ label: "Crear una lista", onClick: onCreate }}
      />
    );
  }

  return (
    <div className={styles.archive}>
      <div className={styles.header}>
        <h2 className={controls.label}>Archivo de sesiones</h2>
        <button
          className={controls.button}
          onClick={() => exportJson(history, "grocery-sessions")}
        >
          ↓ Archivo
        </button>
      </div>
      <ul>
        {history.map((session) => (
          <li key={session.id} className={styles.session}>
            <div className={styles.details}>
              <p className={styles.name}>{session.name}</p>
              <p className={styles.meta}>
                {new Date(session.savedAt).toLocaleString("es-AR")} ·{" "}
                {session.rows.length} productos ·{" "}
                {session.people.map((person) => person.name).join(", ") ||
                  "sin personas"}
              </p>
            </div>
            <button className={controls.button} onClick={() => onLoad(session)}>
              Cargar
            </button>
            <button
              className={controls.button}
              onClick={() => exportJson(session, session.name)}
            >
              ↓ JSON
            </button>
            <button
              className={controls.remove}
              aria-label={`Eliminar ${session.name}`}
              onClick={() => deleteSession(session.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default SessionArchive;
