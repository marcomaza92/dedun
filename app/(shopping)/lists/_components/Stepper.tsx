import { formatNumber } from "../_lib/format";
import { Minus, Plus } from "./icons";
import styles from "./Stepper.module.css";

type Props = {
  /** What is being counted, for screen readers: "Cantidad", "Cantidad de Ana". */
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
};

export default function Stepper({ label, value, min, onChange }: Props) {
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Restar: ${label}`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus />
      </button>
      <output>{formatNumber(value)}</output>
      <button type="button" aria-label={`Sumar: ${label}`} onClick={() => onChange(value + 1)}>
        <Plus />
      </button>
    </div>
  );
}
