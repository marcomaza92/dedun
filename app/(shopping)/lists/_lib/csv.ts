import type { GroceryList, GroceryRow, Person } from "./types";

// Fixed columns: name, category, quantity, unit price, sub-total price.
// Distribution columns follow, with a "PersonName qty" header.
const FIXED_COLUMNS = 5;
const PERSON_SUFFIX = " qty";

const splitLine = (line: string): string[] => {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const char of line) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
};

export const parseCsv = (text: string): GroceryList | null => {
  const lines = text.split("\n").filter((line) => line.trim());
  if (lines.length === 0) return null;

  const headers = splitLine(lines[0]);
  const columns: { person: Person; index: number }[] = [];
  headers.forEach((header, index) => {
    if (
      index >= FIXED_COLUMNS &&
      header.toLowerCase().endsWith(PERSON_SUFFIX)
    ) {
      const name = header.slice(0, -PERSON_SUFFIX.length).trim();
      columns.push({ person: { id: crypto.randomUUID(), name }, index });
    }
  });

  // A header row never has a number in the name column.
  const hasHeader = isNaN(Number(headers[0]));

  const rows: GroceryRow[] = lines
    .slice(hasHeader ? 1 : 0)
    .map((line) => {
      const cells = splitLine(line);
      return {
        id: crypto.randomUUID(),
        name: cells[0] ?? "",
        category: cells[1] ?? "",
        quantity: Number(cells[2]) || 0,
        unitPrice: Number(cells[3]) || 0,
        distribution: Object.fromEntries(
          columns.map(({ person, index }) => [
            person.id,
            Number(cells[index]) || 0,
          ]),
        ),
      };
    })
    .filter((row) => row.name);

  return { people: columns.map(({ person }) => person), rows };
};

export const toCsv = ({ people, rows }: GroceryList): string => {
  const header = [
    "name",
    "category",
    "quantity",
    "unit price",
    "sub-total price",
    ...people.map((person) => `"${person.name}${PERSON_SUFFIX}"`),
  ].join(",");

  const body = rows.map((row) =>
    [
      `"${row.name}"`,
      `"${row.category}"`,
      row.quantity,
      row.unitPrice,
      row.quantity * row.unitPrice,
      ...people.map((person) => row.distribution[person.id] ?? 0),
    ].join(","),
  );

  return [header, ...body].join("\n");
};
