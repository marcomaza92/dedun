"use client";

import { useState } from "react";
import Button from "../../lists/_components/Button";
import ErrorBanner from "../../lists/_components/ErrorBanner";
import screen from "../../lists/_components/Screen.module.css";
import { ChevronRight, Minus, Plus } from "../../lists/_components/icons";
import {
  defaultFactor,
  factorFor,
  MAX_FACTOR,
  MIN_FACTOR,
  monthName,
  percentOf,
  SEASON_CATEGORIES,
  type SeasonCategory,
  type SeasonRule,
} from "../_lib/season";
import ChangeLabel from "./ChangeLabel";
import Footer from "./Footer";
import styles from "./SeasonEditor.module.css";
import SuggestedHeader from "./SuggestedHeader";
import { ChevronLeft } from "./icons";

const STEP = 10;

type Props = {
  name: string;
  /** The month shown first. */
  initialMonth: number;
  rules: readonly SeasonRule[];
  saving: boolean;
  failed: boolean;
  /** Receives only the factors that changed. */
  onSave: (changes: SeasonRule[]) => void;
  onBack: () => void;
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const keyOf = (rule: Pick<SeasonRule, "category" | "month">) => `${rule.month}:${rule.category}`;

export default function SeasonEditor({
  name,
  initialMonth,
  rules,
  saving,
  failed,
  onSave,
  onBack,
}: Props) {
  const [month, setMonth] = useState(initialMonth);
  /** What was touched here and is not saved yet, from every month. */
  const [draft, setDraft] = useState<ReadonlyMap<string, SeasonRule>>(new Map());

  const current = (category: SeasonCategory) =>
    draft.get(keyOf({ category, month }))?.factor ?? factorFor(rules, category, month);

  const edit = (changes: SeasonRule[]) =>
    setDraft((before) => {
      const after = new Map(before);
      for (const change of changes) after.set(keyOf(change), change);
      return after;
    });

  const step = (category: SeasonCategory, by: number) => {
    const factor = (percentOf(current(category)) + by + 100) / 100;
    edit([{ category, month, factor: Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, factor)) }]);
  };

  const reset = () =>
    edit(
      SEASON_CATEGORIES.map((category) => ({
        category,
        month,
        factor: defaultFactor(category, month),
      })),
    );

  const save = () =>
    onSave(
      [...draft.values()].filter(
        (rule) => rule.factor !== factorFor(rules, rule.category, rule.month),
      ),
    );

  /** December is followed by January. */
  const move = (by: number) => setMonth(((month - 1 + by + 12) % 12) + 1);

  return (
    <div className={screen.screen}>
      <SuggestedHeader title="Temporada" name={name} onBack={onBack} />
      <main className={styles.page}>
        {failed && (
          <ErrorBanner title="No pudimos guardar los ajustes">
            Revisá tu conexión e intentá de nuevo.
          </ErrorBanner>
        )}
        <p className={styles.hint}>Elegí cuánto más o menos te sugerimos cada mes.</p>

        <div className={styles.months}>
          <button
            type="button"
            className={styles.arrow}
            aria-label="Mes anterior"
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </button>
          <h2 className={styles.month} aria-live="polite">
            {capitalize(monthName(month))}
          </h2>
          <button
            type="button"
            className={styles.arrow}
            aria-label="Mes siguiente"
            onClick={() => move(1)}
          >
            <ChevronRight />
          </button>
        </div>

        <ul className={styles.categories}>
          {SEASON_CATEGORIES.map((category) => (
            <li key={category} className={styles.row} role="group" aria-label={category}>
              <div className={styles.text}>
                <span className={styles.category}>{category}</span>
                <ChangeLabel factor={current(category)} />
              </div>
              <button
                type="button"
                className={styles.round}
                aria-label={`Sugerir menos: ${category}`}
                disabled={saving || current(category) <= MIN_FACTOR}
                onClick={() => step(category, -STEP)}
              >
                <Minus />
              </button>
              <button
                type="button"
                className={styles.round}
                aria-label={`Sugerir más: ${category}`}
                disabled={saving || current(category) >= MAX_FACTOR}
                onClick={() => step(category, STEP)}
              >
                <Plus />
              </button>
            </li>
          ))}
        </ul>

        <Button variant="link" className={styles.reset} onClick={reset} disabled={saving}>
          Volver a los valores iniciales
        </Button>
      </main>
      <Footer>
        <Button variant="primary" onClick={save} disabled={saving}>
          Guardar ajustes
        </Button>
      </Footer>
    </div>
  );
}
