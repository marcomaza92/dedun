import { useRef, useState } from "react";
import type { Person } from "../_lib/types";
import controls from "./controls.module.css";
import styles from "./Toolbar.module.css";

type Props = {
  people: Person[];
  hasRows: boolean;
  onAddPerson: (name: string) => void;
  onRemovePerson: (id: string) => void;
  onAddRow: () => void;
  onImportCsv: (file: File) => void;
  onImportJson: (file: File) => void;
  onExportCsv: () => void;
  onSaveSession: (name: string) => void;
};

type FileButtonProps = {
  label: string;
  accept: string;
  onSelect: (file: File) => void;
};

const FileButton = ({ label, accept, onSelect }: FileButtonProps) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onSelect(file);
          // Allow selecting the same file again.
          event.target.value = "";
        }}
      />
      <button
        className={controls.button}
        onClick={() => inputRef.current?.click()}
      >
        {label}
      </button>
    </>
  );
};

const Toolbar = ({
  people,
  hasRows,
  onAddPerson,
  onRemovePerson,
  onAddRow,
  onImportCsv,
  onImportJson,
  onExportCsv,
  onSaveSession,
}: Props) => {
  const [personName, setPersonName] = useState("");
  const [sessionName, setSessionName] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const addPerson = () => {
    const name = personName.trim();
    if (!name) return;
    onAddPerson(name);
    setPersonName("");
  };

  const save = () => {
    onSaveSession(
      sessionName.trim() || `Sesión ${new Date().toLocaleDateString("es-AR")}`,
    );
    setSessionName("");
    setIsSaving(false);
  };

  return (
    <div className={styles.toolbar}>
      <span className={controls.label}>Personas</span>
      <input
        className={controls.input}
        value={personName}
        placeholder="Nombre de la persona"
        onChange={(event) => setPersonName(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && addPerson()}
      />
      <button className={controls.button} onClick={addPerson}>
        + Agregar
      </button>
      {people.map((person) => (
        <span key={person.id} className={styles.chip}>
          {person.name}
          <button
            className={controls.remove}
            aria-label={`Quitar a ${person.name}`}
            onClick={() => onRemovePerson(person.id)}
          >
            ×
          </button>
        </span>
      ))}

      <div className={styles.actions}>
        <FileButton label="↑ CSV" accept=".csv" onSelect={onImportCsv} />
        <FileButton label="↑ JSON" accept=".json" onSelect={onImportJson} />
        <button
          className={controls.button}
          onClick={onExportCsv}
          disabled={!hasRows}
        >
          ↓ CSV
        </button>
        {isSaving ? (
          <>
            <input
              className={controls.input}
              value={sessionName}
              placeholder="Nombre de la sesión"
              autoFocus
              onChange={(event) => setSessionName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") save();
                if (event.key === "Escape") setIsSaving(false);
              }}
            />
            <button className={controls.primary} onClick={save}>
              Guardar
            </button>
            <button
              className={controls.button}
              onClick={() => setIsSaving(false)}
            >
              Cancelar
            </button>
          </>
        ) : (
          <button
            className={controls.primary}
            onClick={() => setIsSaving(true)}
            disabled={!hasRows}
          >
            Guardar sesión
          </button>
        )}
        <button className={controls.button} onClick={onAddRow}>
          + Fila
        </button>
      </div>
    </div>
  );
};

export default Toolbar;
