import type { Theme } from "@/lib/theme";
import { CheckCircleIcon, DevicesIcon, MoonIcon, SunIcon } from "./icons";
import styles from "./ThemePicker.module.css";

const OPTIONS = [
  { value: "light", label: "Claro", Icon: SunIcon },
  { value: "dark", label: "Oscuro", Icon: MoonIcon },
  { value: "system", label: "Automático", Icon: DevicesIcon },
] as const;

type Props = { value: Theme; onChange: (theme: Theme) => void };

export default function ThemePicker({ value, onChange }: Props) {
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Tema</legend>
      <div className={styles.options}>
        {OPTIONS.map((option) => {
          const selected = option.value === value;
          // The selected option swaps its icon for a check: not colour alone.
          const Icon = selected ? CheckCircleIcon : option.Icon;
          return (
            <label
              key={option.value}
              className={selected ? `${styles.option} ${styles.selected}` : styles.option}
            >
              <input
                type="radio"
                name="theme"
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className={styles.radio}
              />
              <Icon />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
