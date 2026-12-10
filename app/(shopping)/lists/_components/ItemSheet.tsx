"use client";

import { useState } from "react";
import { CATEGORIES, ITEM_NAME_MAX, parsePrice } from "../_lib/fields";
import { formatMoney, formatNumber } from "../_lib/format";
import type { Item, ItemFields, Measure, Person } from "../_lib/model";
import AddPerson from "./AddPerson";
import Button from "./Button";
import form from "./Form.module.css";
import Sheet from "./Sheet";
import Stepper from "./Stepper";
import { AlertCircle, Trash, UserPlus } from "./icons";

/** Empty when it worked. `version` is set when only part of the product saved. */
export type SaveOutcome = { error?: string; version?: number };

type Props = {
  /** `null` adds a new product. */
  item: Item | null;
  defaultMeasureId: string | null;
  people: Person[];
  measures: Measure[];
  onSave: (base: Item | null, fields: ItemFields) => Promise<SaveOutcome>;
  onRemove: (item: Item) => Promise<SaveOutcome>;
  onAddPerson: (name: string) => Promise<string | null>;
  onClose: () => void;
};

export default function ItemSheet({
  item,
  defaultMeasureId,
  people,
  measures,
  onSave,
  onRemove,
  onAddPerson,
  onClose,
}: Props) {
  // What the product looked like when it was opened: the save is checked
  // against this version, even if a newer one arrives while typing.
  const [base, setBase] = useState(item);
  const [name, setName] = useState(item?.name ?? "");
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [measureId, setMeasureId] = useState(item ? item.measureId : defaultMeasureId);
  const [price, setPrice] = useState(
    item?.unitPrice == null ? "" : formatMoney(item.unitPrice),
  );
  const [category, setCategory] = useState(item?.category ?? "");
  const [split, setSplit] = useState(item?.split ?? {});
  const [addingPerson, setAddingPerson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<"name" | "price" | null>(null);

  const categories =
    category && !CATEGORIES.includes(category) ? [category, ...CATEGORIES] : CATEGORIES;
  const shared = people.reduce((sum, person) => sum + (split[person.id] ?? 0), 0);

  const attempt = async (work: () => Promise<SaveOutcome>) => {
    setBusy(true);
    setError("");
    const outcome = await work();
    // On success the editor closes this sheet.
    if (outcome.error) {
      setError(outcome.error);
      const { version } = outcome;
      if (version) setBase((current) => current && { ...current, version });
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const unitPrice = parsePrice(price);
    if (!name.trim()) return setInvalid("name");
    if (unitPrice === undefined) return setInvalid("price");
    setInvalid(null);
    void attempt(() =>
      onSave(base, {
        name: name.trim(),
        category,
        quantity,
        unitPrice,
        measureId,
        split: Object.fromEntries(
          people
            .filter((person) => split[person.id] > 0)
            .map((person) => [person.id, split[person.id]]),
        ),
      }),
    );
  };

  return (
    <Sheet title={item ? "Editar producto" : "Agregar producto"} onClose={onClose}>
      <form className={form.form} onSubmit={submit} noValidate>
        <label className={form.field}>
          <span className={form.label}>Producto</span>
          <input
            className={form.input}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={ITEM_NAME_MAX}
            aria-invalid={invalid === "name"}
            autoFocus
          />
          {invalid === "name" && (
            <span className={form.error} role="alert">
              <AlertCircle size={18} /> Escribí el nombre del producto.
            </span>
          )}
        </label>

        <div className={form.pair}>
          <div className={form.field}>
            <span className={form.label} aria-hidden="true">
              Cantidad
            </span>
            <Stepper label="Cantidad" value={quantity} min={1} onChange={setQuantity} />
          </div>
          <label className={form.field}>
            <span className={form.label}>Medida</span>
            <select
              className={form.input}
              value={measureId ?? ""}
              onChange={(event) => setMeasureId(event.target.value || null)}
            >
              <option value="">Sin medida</option>
              {measures.map((measure) => (
                <option key={measure.id} value={measure.id}>
                  {measure.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className={form.pair}>
          <label className={form.field}>
            <span className={form.label}>Precio unitario</span>
            <input
              className={form.input}
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              inputMode="decimal"
              placeholder="$ 0,00"
              aria-invalid={invalid === "price"}
            />
            {invalid === "price" && (
              <span className={form.error} role="alert">
                <AlertCircle size={18} /> Usá solo números.
              </span>
            )}
          </label>
          <label className={form.field}>
            <span className={form.label}>Categoría</span>
            <select
              className={form.input}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">Sin categoría</option>
              {categories.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        </div>

        <div className={form.row}>
          <span className={form.label}>Reparto</span>
          <Button variant="link" onClick={() => setAddingPerson((open) => !open)}>
            <UserPlus size={20} /> Agregar persona
          </Button>
        </div>
        {addingPerson && (
          <AddPerson
            onAdd={async (person) => {
              const problem = await onAddPerson(person);
              if (!problem) setAddingPerson(false);
              return problem;
            }}
          />
        )}
        {people.map((person) => (
          <div key={person.id} className={form.row}>
            <span>{person.name}</span>
            <Stepper
              label={`Cantidad de ${person.name}`}
              value={split[person.id] ?? 0}
              min={0}
              onChange={(value) => setSplit((current) => ({ ...current, [person.id]: value }))}
            />
          </div>
        ))}
        {shared > 0 && shared !== quantity && (
          <p className={form.hint} role="status">
            El reparto suma {formatNumber(shared)} de {formatNumber(quantity)}.
          </p>
        )}

        {error && (
          <p className={form.error} role="alert">
            <AlertCircle size={18} /> {error}
          </p>
        )}

        <div className={form.actions}>
          <Button type="submit" variant="primary" disabled={busy}>
            Guardar producto
          </Button>
          {base && (
            <Button variant="danger" disabled={busy} onClick={() => attempt(() => onRemove(base))}>
              <Trash size={20} /> Quitar de la lista
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
