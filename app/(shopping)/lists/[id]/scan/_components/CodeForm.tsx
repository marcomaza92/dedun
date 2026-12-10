"use client";

import { useId, useState } from "react";
import { isBarcode } from "@/lib/stores/parse";
import form from "../../../_components/Form.module.css";
import { AlertCircle } from "../../../_components/icons";
import styles from "./CodeForm.module.css";

type Props = {
  /** The footer's button submits this form. */
  id: string;
  onSubmit: (barcode: string) => void;
};

export default function CodeForm({ id, onSubmit }: Props) {
  const inputId = useId();
  const noteId = `${inputId}-note`;
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);

  return (
    <form
      id={id}
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // Printed barcodes are spaced out in groups.
        const digits = code.replace(/\s/g, "");
        if (isBarcode(digits)) onSubmit(digits);
        else setInvalid(true);
      }}
    >
      <h2 className={styles.title}>Escribí el código</h2>
      <div className={form.field}>
        <label className={form.label} htmlFor={inputId}>
          Código de barras
        </label>
        <input
          id={inputId}
          className={form.input}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="search"
          autoFocus
          value={code}
          aria-invalid={invalid || undefined}
          aria-describedby={noteId}
          onChange={(event) => {
            setCode(event.target.value);
            setInvalid(false);
          }}
        />
        {invalid ? (
          <p className={form.error} role="alert" id={noteId}>
            <AlertCircle size={18} /> Un código de barras tiene entre 8 y 14 números.
          </p>
        ) : (
          <p className={form.hint} id={noteId}>
            Son los números que están debajo de las barras.
          </p>
        )}
      </div>
    </form>
  );
}
