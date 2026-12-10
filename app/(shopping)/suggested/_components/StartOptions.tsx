import { plural } from "../../lists/_lib/format";
import { summary } from "../_lib/derive";
import type { StartOption } from "../_lib/model";
import { monthName } from "../_lib/season";
import styles from "./StartOptions.module.css";
import { Check, Info } from "./icons";

type Props = {
  options: readonly StartOption[];
  selected: StartOption["kind"] | undefined;
  onSelect: (kind: StartOption["kind"]) => void;
  /** Whether the app knows how often anything is bought. */
  hasPattern: boolean;
  month: number;
};

/** PTS section 9: too little history, so offer favorites and the latest list. */
export default function StartOptions({ options, selected, onSelect, hasPattern, month }: Props) {
  return (
    <>
      <div className={styles.notice}>
        <Info />
        <p>
          {hasPattern
            ? `Según tus compras, en ${monthName(month)} no te toca nada.`
            : "Todavía no sabemos cada cuánto comprás."}{" "}
          {options.length > 0
            ? "Mientras tanto, empezá con algo que ya tenés."
            : "Cuando marques más compras, te vamos a sugerir una lista."}
        </p>
      </div>

      {options.length > 0 && (
        <fieldset className={styles.options}>
          <legend className={styles.legend}>¿Con qué querés empezar?</legend>
          <div className={styles.grid}>
            {options.map((option) => (
              <label key={option.kind} className={styles.option}>
                <input
                  type="radio"
                  name="start"
                  className={styles.radio}
                  checked={selected === option.kind}
                  onChange={() => onSelect(option.kind)}
                />
                <span className={styles.mark} aria-hidden="true">
                  <Check size={16} />
                </span>
                <span className={styles.text}>
                  <span className={styles.title}>
                    {option.kind === "list" ? "Tu última lista" : "Tus favoritos"}
                  </span>
                  <span className={styles.count}>
                    {option.name && `${option.name} · `}
                    {plural(option.rows.length, "producto", "productos")}
                  </span>
                  <span className={styles.summary}>
                    {summary(option.rows.map((row) => row.name))}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
