import { toCsv, parseCsv } from "./csv";
import { ITEM_NAME_MAX } from "./fields";
import type { Item, Person } from "./model";
import type { ImportRow } from "./repository";

/** The products of a CSV file, ready to import. `null` when there are none. */
export function rowsFromCsv(text: string): ImportRow[] | null {
  const parsed = parseCsv(text);
  if (!parsed || parsed.rows.length === 0) return null;
  const names = new Map(parsed.people.map((person) => [person.id, person.name.trim()]));

  return parsed.rows.map((row) => ({
    name: row.name.slice(0, ITEM_NAME_MAX),
    category: row.category.slice(0, 60),
    // The database needs a quantity above zero.
    quantity: row.quantity > 0 ? row.quantity : 1,
    unitPrice: row.unitPrice > 0 ? row.unitPrice : null,
    split: Object.fromEntries(
      Object.entries(row.distribution)
        .map(([id, quantity]) => [names.get(id) ?? "", quantity] as const)
        .filter(([name, quantity]) => name && quantity > 0),
    ),
  }));
}

export function itemsToCsv(items: Item[], people: Person[]): string {
  return toCsv({
    people,
    rows: items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      unitPrice: item.unitPrice ?? 0,
      distribution: item.split,
    })),
  });
}
