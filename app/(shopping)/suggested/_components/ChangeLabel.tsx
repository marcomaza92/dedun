import { Minus } from "../../lists/_components/icons";
import { changeLabel, percentOf } from "../_lib/season";
import styles from "./ChangeLabel.module.css";
import { ArrowDown, ArrowUp } from "./icons";

/** "↓ 30 % menos". The words carry the meaning; the arrow repeats it. */
export default function ChangeLabel({ factor }: { factor: number }) {
  const percent = percentOf(factor);
  const Arrow = percent < 0 ? ArrowDown : percent > 0 ? ArrowUp : Minus;
  return (
    <span className={styles.change}>
      <Arrow size={18} />
      {changeLabel(factor)}
    </span>
  );
}
