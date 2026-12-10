import styles from "./DateField.module.css";
import { Calendar } from "./icons";

type Props = {
  /** Read out by screen readers. */
  label: string;
  /** What the control shows. */
  text: string;
  /** `YYYY-MM-DD`. */
  value: string;
  max: string;
  /** "field" looks like an input, "button" like an outlined button. */
  variant: "field" | "button";
  invalid?: boolean;
  onChange: (value: string) => void;
};

/**
 * A date written the Argentine way. The browser's own date input sits on top,
 * invisible, so its calendar and keyboard handling still work.
 */
export default function DateField({ label, text, value, max, variant, invalid, onChange }: Props) {
  return (
    <span className={`${styles.date} ${styles[variant]}`} data-invalid={invalid || undefined}>
      {variant === "button" && <Calendar size={20} />}
      <span aria-hidden="true">{text}</span>
      {variant === "field" && <Calendar size={20} />}
      <input
        type="date"
        className={styles.input}
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        max={max}
        required
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => {
          try {
            event.currentTarget.showPicker();
          } catch {
            // Not every browser has it; typing the date still works.
          }
        }}
      />
    </span>
  );
}
