"use client";

import { useRef, useState } from "react";
import { MAX_ITEM_NAME_LENGTH } from "@/lib/pricing/types";
import { normalizeQuery } from "@/lib/pricing/query";
import Button from "../../../_components/Button";
import styles from "./SearchAgain.module.css";
import { Close } from "../../../_components/icons";
import { Search } from "./icons";

type Props = {
  /** What was searched last. */
  query: string;
  suggestions: string[];
  /** The item's title block, above the field. */
  children: React.ReactNode;
  onSearch: (query: string) => void;
  onBack: () => void;
};

export default function SearchAgain({ query, suggestions, children, onSearch, onBack }: Props) {
  const [text, setText] = useState(query);
  const input = useRef<HTMLInputElement>(null);
  const cleaned = normalizeQuery(text);

  return (
    <main className={styles.layout}>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (cleaned) onSearch(cleaned);
        }}
      >
        {children}
        <label className={styles.label} htmlFor="search-again">
          ¿Qué buscás?
        </label>
        <div className={styles.field}>
          <Search size={20} />
          <input
            ref={input}
            id="search-again"
            className={styles.input}
            value={text}
            maxLength={MAX_ITEM_NAME_LENGTH}
            autoComplete="off"
            enterKeyHint="search"
            aria-describedby="search-again-help"
            autoFocus
            onChange={(event) => setText(event.target.value)}
          />
          {text && (
            <button
              type="button"
              className={styles.clear}
              aria-label="Borrar la búsqueda"
              onClick={() => {
                setText("");
                input.current?.focus();
              }}
            >
              <Close />
            </button>
          )}
        </div>
        <p id="search-again-help" className={styles.help}>
          Escribí el nombre o la marca como lo ves en el súper.
        </p>
        {suggestions.length > 0 && (
          <>
            <p className={styles.label}>Probá también</p>
            <ul className={styles.suggestions}>
              {suggestions.map((suggestion) => (
                <li key={suggestion}>
                  <Button variant="secondary" onClick={() => onSearch(suggestion)}>
                    <Search size={20} /> {suggestion}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className={styles.actions}>
          <Button variant="primary" type="submit" disabled={!cleaned}>
            Buscar
          </Button>
          <Button variant="link" onClick={onBack}>
            Volver a las opciones
          </Button>
        </div>
      </form>
    </main>
  );
}
