"use client";

import { useState } from "react";
import { STORE_IDS } from "@/lib/stores/types";
import { CheckCircle } from "../../../_components/icons";
import type { Store } from "../../../_lib/model";
import { STORE_NAMES } from "../_lib/copy";
import { Circle } from "./icons";
import styles from "./StoreChoice.module.css";

type Props = {
  /** The footer's button submits this form. */
  id: string;
  current: Store | null;
  onChoose: (store: Store) => void;
};

export default function StoreChoice({ id, current, onChoose }: Props) {
  const [picked, setPicked] = useState<Store>(current ?? "dino");

  return (
    <form
      id={id}
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onChoose(picked);
      }}
    >
      <fieldset>
        <legend className={styles.title}>¿En qué súper estás?</legend>
        <p className={styles.hint}>
          Usamos sus precios mientras comprás. Podés cambiarlo cuando quieras.
        </p>
        {STORE_IDS.map((store) => (
          <label key={store} className={styles.option}>
            <input
              type="radio"
              name="store"
              checked={picked === store}
              onChange={() => setPicked(store)}
            />
            <span className={styles.initial} aria-hidden="true">
              {STORE_NAMES[store].charAt(0)}
            </span>
            <span className={styles.name}>{STORE_NAMES[store]}</span>
            <span className={styles.mark}>
              {picked === store ? <CheckCircle size={28} /> : <Circle size={28} />}
            </span>
          </label>
        ))}
      </fieldset>
    </form>
  );
}
