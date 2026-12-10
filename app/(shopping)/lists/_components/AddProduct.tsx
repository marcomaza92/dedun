"use client";

import { useState } from "react";
import { ITEM_NAME_MAX } from "../_lib/fields";
import styles from "./AddProduct.module.css";
import { Plus } from "./icons";

/** Type a name and press Enter. `onAdd` says whether it was saved. */
export default function AddProduct({ onAdd }: { onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <form
      className={styles.add}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || saving) return;
        setSaving(true);
        // Keep what was typed if it could not be saved.
        if (await onAdd(name.trim())) setName("");
        setSaving(false);
      }}
    >
      <button type="submit" aria-label="Agregar" disabled={saving}>
        <Plus />
      </button>
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-label="Agregar un producto"
        placeholder="Agregar un producto"
        maxLength={ITEM_NAME_MAX}
        enterKeyHint="done"
      />
    </form>
  );
}
