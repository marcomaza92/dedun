import type { GroceryRow } from "./types";

export const formatCurrency = (amount: number) =>
  `$${amount.toLocaleString("es-AR")}`;

export const grandTotal = (rows: GroceryRow[]) =>
  rows.reduce((sum, row) => sum + row.quantity * row.unitPrice, 0);

export const personTotal = (rows: GroceryRow[], personId: string) =>
  rows.reduce(
    (sum, row) => sum + (row.distribution[personId] ?? 0) * row.unitPrice,
    0,
  );
