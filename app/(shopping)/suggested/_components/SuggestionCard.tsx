import { Close, Minus, Plus } from "../../lists/_components/icons";
import { formatNumber } from "../../lists/_lib/format";
import { quantities, reason } from "../_lib/derive";
import type { Candidate } from "../_lib/model";
import { seasonName, type SeasonRule } from "../_lib/season";
import styles from "./SuggestionCard.module.css";
import { Sun } from "./icons";

type Props = {
  candidate: Candidate;
  /** The name of the measure the quantity counts, if it has one. */
  measure: string | undefined;
  rules: readonly SeasonRule[];
  month: number;
  /** What the user set by hand, if they did. */
  chosen: number | undefined;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function SuggestionCard({
  candidate,
  measure,
  rules,
  month,
  chosen,
  onQuantity,
  onRemove,
}: Props) {
  const { usual, suggested } = quantities(candidate, rules, month);
  const quantity = chosen ?? suggested;
  const label = `Cantidad de ${candidate.name}`;

  return (
    <article className={styles.card} aria-label={candidate.name}>
      <h3 className={styles.name}>{candidate.name}</h3>
      <p className={styles.reason}>{reason(candidate, measure)}</p>
      {suggested !== usual && (
        <p className={styles.season}>
          <Sun size={16} /> {capitalize(seasonName(month))}: {suggested} en vez de {usual}
        </p>
      )}
      <div className={styles.controls}>
        <div className={styles.stepper} role="group" aria-label={label}>
          <button
            type="button"
            className={styles.round}
            aria-label={`Restar: ${label}`}
            disabled={quantity <= 1}
            onClick={() => onQuantity(quantity - 1)}
          >
            <Minus />
          </button>
          <output className={styles.quantity}>{formatNumber(quantity)}</output>
          <button
            type="button"
            className={styles.round}
            aria-label={`Sumar: ${label}`}
            onClick={() => onQuantity(quantity + 1)}
          >
            <Plus />
          </button>
        </div>
        <button
          type="button"
          className={styles.remove}
          aria-label={`Quitar ${candidate.name}`}
          onClick={onRemove}
        >
          <Close size={20} /> Quitar
        </button>
      </div>
    </article>
  );
}
