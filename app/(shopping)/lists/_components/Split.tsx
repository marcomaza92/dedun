import { formatMoney, personShare } from "../_lib/format";
import type { Item, Person } from "../_lib/model";
import styles from "./Split.module.css";

type Props = { items: Item[]; people: Person[]; layout: "row" | "column" };

/** What each person's share of the list adds up to. */
export default function Split({ items, people, layout }: Props) {
  return (
    <div className={layout === "row" ? styles.row : styles.column}>
      <h2>Reparto</h2>
      <dl>
        {people.map((person) => (
          <div key={person.id}>
            <dt>{person.name}</dt>
            <dd>{formatMoney(personShare(items, person))}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
