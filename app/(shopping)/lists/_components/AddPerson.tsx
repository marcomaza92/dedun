"use client";

import { useState } from "react";
import { PERSON_NAME_MAX } from "../_lib/fields";
import Button from "./Button";
import form from "./Form.module.css";
import { AlertCircle } from "./icons";

/** Not a <form>: it also sits inside the product form. */
export default function AddPerson({ onAdd }: { onAdd: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const problem = await onAdd(name.trim());
    setError(problem ?? "");
    if (!problem) setName("");
    setBusy(false);
  };

  return (
    <div className={form.field}>
      <div className={form.inline}>
        <input
          className={form.input}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            void add();
          }}
          aria-label="Nombre de la persona"
          placeholder="Nombre de la persona"
          maxLength={PERSON_NAME_MAX}
          autoFocus
        />
        <Button variant="secondary" onClick={add} disabled={busy}>
          Agregar
        </Button>
      </div>
      {error && (
        <p className={form.error} role="alert">
          <AlertCircle size={18} /> {error}
        </p>
      )}
    </div>
  );
}
