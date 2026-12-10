import Button from "../../lists/_components/Button";
import { factorFor, monthName, SEASON_CATEGORIES, seasonName, type SeasonRule } from "../_lib/season";
import ChangeLabel from "./ChangeLabel";
import styles from "./SeasonSummary.module.css";
import { Sun } from "./icons";

type Props = { month: number; rules: readonly SeasonRule[]; onEdit: () => void };

/** What the season changes: a short banner, or a side panel on wide screens. */
export default function SeasonSummary({ month, rules, onEdit }: Props) {
  const factors = SEASON_CATEGORIES.map((category) => ({
    category,
    factor: factorFor(rules, category, month),
  }));
  const adjusted = factors.some(({ factor }) => factor !== 1);

  return (
    <>
      <div className={styles.banner}>
        <Sun />
        <p>
          {adjusted
            ? `Ajustamos cantidades porque en ${monthName(month)} es ${seasonName(month)}.`
            : `En ${monthName(month)} no cambiamos las cantidades.`}
        </p>
        <Button variant="link" className={styles.edit} onClick={onEdit}>
          Editar
        </Button>
      </div>

      <section className={styles.panel} aria-labelledby="season-heading">
        <h2 id="season-heading" className={styles.title}>
          <Sun /> Ajustes de {monthName(month)}
        </h2>
        <p className={styles.explanation}>
          {adjusted
            ? `Cambiamos algunas cantidades porque es ${seasonName(month)}.`
            : "Este mes no cambiamos ninguna cantidad."}
        </p>
        <dl className={styles.factors}>
          {factors.map(({ category, factor }) => (
            <div key={category}>
              <dt>{category}</dt>
              <dd>
                <ChangeLabel factor={factor} />
              </dd>
            </div>
          ))}
        </dl>
        <Button variant="secondary" onClick={onEdit}>
          Editar ajustes
        </Button>
      </section>
    </>
  );
}
