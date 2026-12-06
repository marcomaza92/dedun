import { downloadFile } from "../_lib/download";
import { deleteSession } from "../_lib/sessions";
import type { GrocerySession } from "../_lib/types";
import controls from "./controls.module.css";
import styles from "./SessionArchive.module.css";

type Props = {
  sessions: GrocerySession[];
  onLoad: (session: GrocerySession) => void;
};

const exportJson = (data: unknown, name: string) =>
  downloadFile(
    JSON.stringify(data, null, 2),
    `${name.replace(/\s+/g, "-").toLowerCase()}.json`,
    "application/json",
  );

const SessionArchive = ({ sessions, onLoad }: Props) => {
  if (sessions.length === 0) return null;

  return (
    <div className={styles.archive}>
      <div className={styles.header}>
        <h2 className={controls.label}>Session archive</h2>
        <button
          className={controls.button}
          onClick={() => exportJson(sessions, "grocery-sessions")}
        >
          ↓ Archive
        </button>
      </div>
      <ul>
        {sessions.map((session) => (
          <li key={session.id} className={styles.session}>
            <div className={styles.details}>
              <p className={styles.name}>{session.name}</p>
              <p className={styles.meta}>
                {new Date(session.savedAt).toLocaleString()} ·{" "}
                {session.rows.length} items ·{" "}
                {session.people.map((person) => person.name).join(", ") ||
                  "no people"}
              </p>
            </div>
            <button className={controls.button} onClick={() => onLoad(session)}>
              Load
            </button>
            <button
              className={controls.button}
              onClick={() => exportJson(session, session.name)}
            >
              ↓ JSON
            </button>
            <button
              className={controls.remove}
              aria-label={`Delete ${session.name}`}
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
