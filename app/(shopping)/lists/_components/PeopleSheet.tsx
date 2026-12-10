"use client";

import { useState } from "react";
import { formatMoney, personShare } from "../_lib/format";
import type { Item, Person } from "../_lib/model";
import AddPerson from "./AddPerson";
import form from "./Form.module.css";
import screen from "./Screen.module.css";
import Sheet from "./Sheet";
import { AlertCircle, Trash } from "./icons";

type Props = {
  items: Item[];
  people: Person[];
  onAdd: (name: string) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
  onClose: () => void;
};

export default function PeopleSheet({ items, people, onAdd, onRemove, onClose }: Props) {
  const [error, setError] = useState("");

  return (
    <Sheet title="Personas" onClose={onClose}>
      <div className={form.form}>
        <p className={form.hint}>
          {people.length === 0
            ? "Agregá personas para repartir lo que compran entre ellas."
            : "Las mismas personas aparecen en todas tus listas. Si quitás a alguien, sale del reparto en todas."}
        </p>
        {people.map((person) => (
          <div key={person.id} className={form.row}>
            <span>{person.name}</span>
            <span className={form.inline}>
              <strong>{formatMoney(personShare(items, person))}</strong>
              <button
                type="button"
                className={screen.iconButton}
                aria-label={`Quitar a ${person.name}`}
                onClick={async () => setError((await onRemove(person.id)) ?? "")}
              >
                <Trash size={20} />
              </button>
            </span>
          </div>
        ))}
        {error && (
          <p className={form.error} role="alert">
            <AlertCircle size={18} /> {error}
          </p>
        )}
        <AddPerson onAdd={onAdd} />
      </div>
    </Sheet>
  );
}
