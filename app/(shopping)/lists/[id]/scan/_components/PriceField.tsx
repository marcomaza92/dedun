import { useId } from "react";
import { AlertCircle } from "../../../_components/icons";
import form from "../../../_components/Form.module.css";
import { parsePrice } from "../../../_lib/fields";
import { priceText } from "../_lib/copy";
import { Pencil } from "./icons";
import styles from "./PriceField.module.css";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The unit price, or what the number means. */
  helper?: string | null;
  error?: string;
};

/** The big, easy to correct price. */
export default function PriceField({ label, value, onChange, helper, error }: Props) {
  const id = useId();
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;

  return (
    <div className={form.field}>
      <label className={form.label} htmlFor={id}>
        {label}
      </label>
      <div className={`${styles.box} ${error ? styles.invalid : ""}`}>
        <span aria-hidden="true">$</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : helper ? helperId : undefined}
          // One tap and type: the old number is replaced.
          onFocus={(event) => event.target.select()}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            const price = parsePrice(value);
            if (typeof price === "number") onChange(priceText(price));
          }}
        />
        <Pencil />
      </div>
      {error ? (
        <p className={form.error} role="alert" id={errorId}>
          <AlertCircle size={18} /> {error}
        </p>
      ) : (
        helper && (
          <p className={form.hint} id={helperId}>
            {helper}
          </p>
        )
      )}
    </div>
  );
}
