"use client";

import { useEffect, useId, useRef } from "react";
import { Close } from "./icons";
import screen from "./Screen.module.css";
import styles from "./Sheet.module.css";

type Props = {
  title: React.ReactNode;
  onClose: () => void;
  /** Extra class for a sheet that needs another shape. */
  className?: string;
  children: React.ReactNode;
};

/** A modal dialog: rises from the bottom on a phone, centred on wider screens. */
export default function Sheet({ title, onClose, className, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={[styles.sheet, className].filter(Boolean).join(" ")}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className={styles.heading}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className={screen.iconButton} aria-label="Cerrar" onClick={onClose}>
          <Close />
        </button>
      </div>
      {children}
    </dialog>
  );
}
