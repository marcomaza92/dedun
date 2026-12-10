import { NAME_MAX_LENGTH } from "../_lib/profile";
import styles from "./NameField.module.css";

type Props = { value: string; onChange: (value: string) => void };

export default function NameField({ value, onChange }: Props) {
  return (
    <div className={styles.field}>
      <label htmlFor="profile-name" className={styles.label}>
        Nombre
      </label>
      <input
        id="profile-name"
        name="name"
        type="text"
        autoComplete="name"
        placeholder="Ej: Ana"
        maxLength={NAME_MAX_LENGTH}
        className={styles.input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
