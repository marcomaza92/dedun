"use client";

import { useState } from "react";
import type { ComparisonUnit } from "@/lib/measures";
import type { Option, Options } from "../_lib/options";
import OptionCard from "./OptionCard";
import styles from "./OptionLists.module.css";
import { Check } from "./icons";

type Tab = "popular" | "cheapest";

const TITLES: Record<Tab, string> = { popular: "Populares", cheapest: "Más baratos" };

const BY: Record<ComparisonUnit, string> = {
  kg: "kilo",
  l: "litro",
  unit: "unidad",
  m: "metro",
};

type Props = {
  options: Options;
  /** False when one store did not answer, so the copy does not claim both. */
  bothStores: boolean;
  selected: string | null;
  /** Set when the Dino options come from saved prices. */
  dinoSavedAt?: string;
  onSelect: (option: Option) => void;
  onSearchAgain: () => void;
};

/** Both lists side by side; on a phone, one at a time behind two tabs. */
export default function OptionLists({
  options,
  bothStores,
  selected,
  dinoSavedAt,
  onSelect,
  onSearchAgain,
}: Props) {
  const [tab, setTab] = useState<Tab>("popular");
  const by = options.per ? BY[options.per] : null;

  const hints: Record<Tab, [wide: string, phone: string]> = {
    popular: [
      "Lo que ya compraste y el orden de cada tienda.",
      "Primero lo que ya compraste; después, el orden de cada tienda.",
    ],
    cheapest: [
      by ? `Por precio por ${by}.` : "Por precio.",
      `Ordenados por precio${by ? ` por ${by}` : ""}${bothStores ? ", en las dos tiendas" : ""}.`,
    ],
  };

  return (
    <>
      <div className={styles.tabs} role="group" aria-label="Qué opciones ver">
        {(["popular", "cheapest"] as const).map((name) => (
          <button
            key={name}
            type="button"
            className={styles.tab}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {tab === name && <Check size={18} />}
            {TITLES[name]}
          </button>
        ))}
      </div>

      <div className={styles.columns}>
        {(["popular", "cheapest"] as const).map((name) => (
          <section
            key={name}
            className={`${styles.column} ${tab === name ? "" : styles.hidden}`}
            aria-label={TITLES[name]}
          >
            <h3 className={styles.title}>{TITLES[name]}</h3>
            <p className={styles.hint}>
              <span className={styles.wide}>{hints[name][0]}</span>
              <span className={styles.phone}>{hints[name][1]}</span>
            </p>
            {options[name].length === 0 ? (
              <div className={styles.none}>
                <p>No encontramos suficientes opciones para este producto.</p>
                <button type="button" className={styles.again} onClick={onSearchAgain}>
                  Buscar con otras palabras
                </button>
              </div>
            ) : (
              <ul className={styles.list}>
                {options[name].map((option, at) => (
                  <li key={option.key}>
                    <OptionCard
                      option={option}
                      cheapest={name === "cheapest" && at === 0}
                      selected={selected === option.key}
                      savedAt={option.product.store === "dino" ? dinoSavedAt : undefined}
                      onSelect={() => onSelect(option)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
