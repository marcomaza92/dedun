"use client";

import { useState } from "react";
import { LIST_NAME_MAX } from "../_lib/fields";
import type { RenameResult } from "../_lib/model";
import Button from "./Button";
import form from "./Form.module.css";
import Sheet from "./Sheet";
import { AlertCircle } from "./icons";

type Props = {
  name: string;
  version: number;
  onRename: (version: number, name: string) => Promise<RenameResult>;
  onSaved: () => void;
  onClose: () => void;
};

export default function RenameSheet({ name, version, onRename, onSaved, onClose }: Props) {
  const [draft, setDraft] = useState(name);
  // The version the user saw. It only moves after they are told about a change.
  const [base, setBase] = useState(version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return setError("Escribí un nombre para la lista.");
    setBusy(true);
    const result = await onRename(base, draft.trim());
    if (result.status === "saved") return onSaved();
    if (result.status === "conflict") {
      setBase(result.version);
      setError(
        `Esta lista cambió en otro dispositivo: ahora se llama “${result.name}”. Guardá de nuevo para usar tu nombre.`,
      );
    } else {
      setError("No pudimos cambiar el nombre. Intentá de nuevo.");
    }
    setBusy(false);
  };

  return (
    <Sheet title="Cambiar nombre" onClose={onClose}>
      <form className={form.form} onSubmit={submit} noValidate>
        <label className={form.field}>
          <span className={form.label}>Nombre de la lista</span>
          <input
            className={form.input}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={LIST_NAME_MAX}
            autoFocus
          />
        </label>
        {error && (
          <p className={form.error} role="alert">
            <AlertCircle size={18} /> {error}
          </p>
        )}
        <div className={form.actions}>
          <Button type="submit" variant="primary" disabled={busy}>
            Guardar nombre
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
