import { changedFields, type FieldKey } from "../_lib/fields";
import { formatMoney, formatNumber } from "../_lib/format";
import type { Item, ItemFields, Measure, Person } from "../_lib/model";
import Button from "./Button";
import styles from "./ConflictView.module.css";
import ErrorBanner from "./ErrorBanner";
import { Cloud, Phone } from "./icons";

export type Conflict = {
  /** The product as the user opened it. */
  base: Item;
  /** What they tried to save; `null` means they tried to remove it. */
  mine: ItemFields | null;
  /** What is stored now; `null` means it was removed elsewhere. */
  current: Item | null;
};

type Props = {
  conflict: Conflict;
  people: Person[];
  measures: Measure[];
  busy: boolean;
  problem: string;
  onShowUpdated: () => void;
  onSaveAnyway: () => void;
};

function describe(
  field: FieldKey,
  values: ItemFields,
  people: Person[],
  measures: Measure[],
): string {
  switch (field) {
    case "name":
      return `Producto: ${values.name}`;
    case "quantity":
      return `Cantidad: ${formatNumber(values.quantity)}`;
    case "measureId":
      return `Medida: ${measures.find((m) => m.id === values.measureId)?.name ?? "sin medida"}`;
    case "unitPrice":
      return values.unitPrice === null
        ? "Sin precio"
        : `Precio unitario: ${formatMoney(values.unitPrice)}`;
    case "category":
      return `Categoría: ${values.category || "sin categoría"}`;
    case "split": {
      const shares = people
        .filter((person) => values.split[person.id])
        .map((person) => `${person.name} ${formatNumber(values.split[person.id])}`);
      return `Reparto: ${shares.join(", ") || "sin repartir"}`;
    }
  }
}

export default function ConflictView({
  conflict: { base, mine, current },
  people,
  measures,
  busy,
  problem,
  onShowUpdated,
  onSaveAnyway,
}: Props) {
  const myFields: FieldKey[] = mine ? changedFields(base, mine) : [];
  // Also show what the other device changed, even in fields this one did not touch.
  const storedFields = current
    ? [...new Set([...myFields, ...changedFields(base, current)])]
    : [];
  if (current && storedFields.length === 0) storedFields.push("quantity");
  const lines = (fields: FieldKey[], values: ItemFields) =>
    fields.map((field) => <strong key={field}>{describe(field, values, people, measures)}</strong>);

  return (
    <div className={styles.wrapper}>
      <div className={styles.card}>
        <ErrorBanner title="Esta lista cambió en otro dispositivo">
          No guardamos tu último cambio para no pisar el otro.
        </ErrorBanner>

        <div className={styles.compare}>
          <h2>{base.name}</h2>
          <div className={styles.side}>
            <Phone />
            <p>
              <span>Tu cambio</span>
              {mine ? (
                lines(myFields.length ? myFields : ["quantity"], mine)
              ) : (
                <strong>Quitar de la lista</strong>
              )}
            </p>
          </div>
          <div className={styles.side}>
            <Cloud />
            <p>
              <span>Lo que está guardado</span>
              {current ? lines(storedFields, current) : <strong>Se quitó de la lista</strong>}
            </p>
          </div>
        </div>

        {problem && <ErrorBanner title="Algo salió mal">{problem}</ErrorBanner>}

        <div className={styles.actions}>
          <Button variant="primary" disabled={busy} onClick={onShowUpdated}>
            Ver la lista actualizada
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onSaveAnyway}>
            Guardar mi cambio igual
          </Button>
        </div>
      </div>
    </div>
  );
}
