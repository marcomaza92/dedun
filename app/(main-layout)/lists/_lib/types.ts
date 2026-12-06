export type Person = { id: string; name: string };

export type GroceryRow = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  distribution: Record<string, number>;
};

export type GroceryList = {
  people: Person[];
  rows: GroceryRow[];
};

export type GrocerySession = GroceryList & {
  id: string;
  name: string;
  savedAt: string;
};
