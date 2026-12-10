import type { ScanItem } from "@/app/(shopping)/lists/[id]/scan/_lib/model";
import type { CartLine } from "@/app/(shopping)/lists/_lib/cart";

export const item = (id: string, name: string, extra: Partial<ScanItem> = {}): ScanItem => ({
  id,
  name,
  category: "",
  quantity: 1,
  unitPrice: null,
  barcodes: [],
  ...extra,
});

export const line = (extra: Partial<CartLine> = {}): CartLine => ({
  id: "line",
  itemId: null,
  name: "Algo",
  barcode: null,
  store: "dino",
  quantity: 1,
  unitPrice: 100,
  ...extra,
});
