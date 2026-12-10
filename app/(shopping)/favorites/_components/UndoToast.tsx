"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./UndoToast.module.css";
import { EyeOff } from "./icons";

const VISIBLE_MS = 8000;

type Props = { message: string; onUndo: () => void; onDismiss: () => void };

/** Says what was just hidden and offers to take it back. */
export default function UndoToast({ message, onUndo, onDismiss }: Props) {
  // It stays while someone is on it, so "Deshacer" does not vanish under them.
  const [held, setHeld] = useState(false);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => dismiss.current(), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [held]);

  return (
    <div
      className={styles.toast}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <EyeOff size={20} />
      <p className={styles.message} role="status">
        {message}
      </p>
      <button type="button" className={styles.undo} onClick={onUndo}>
        Deshacer
      </button>
    </div>
  );
}
