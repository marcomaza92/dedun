"use client";

import { useState } from "react";
import Button from "./Button";
import form from "./Form.module.css";
import Sheet from "./Sheet";
import { AlertCircle } from "./icons";

type Props = {
  name: string;
  onDelete: () => Promise<boolean>;
  onClose: () => void;
};

export default function DeleteListSheet({ name, onDelete, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <Sheet title="¿Borrar la lista?" onClose={onClose}>
      <div className={form.form}>
        <p className={form.hint}>
          Vas a borrar “{name}” y todos sus productos. Tus compras anteriores quedan en el
          historial.
        </p>
        {failed && (
          <p className={form.error} role="alert">
            <AlertCircle size={18} /> No pudimos borrar la lista. Intentá de nuevo.
          </p>
        )}
        <div className={form.actions}>
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFailed(false);
              if (!(await onDelete())) {
                setFailed(true);
                setBusy(false);
              }
            }}
          >
            Sí, borrar la lista
          </Button>
          <Button variant="link" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
