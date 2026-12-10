import {
  parseSizeFromName,
  pricePerBaseUnit,
  type ComparisonUnit,
  type UnitPrice,
} from "@/lib/measures";
import type { Item, Person } from "./model";

// Spanish (Argentina) formatting. Dates use Córdoba's clock on the server and
// in the browser, so both render the same text.
const TIME_ZONE = "America/Argentina/Cordoba";
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** `$ 1.250,00` */
export const formatMoney = (amount: number) =>
  `$ ${amount.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const formatNumber = (value: number) =>
  value.toLocaleString("es-AR", { maximumFractionDigits: 3 });

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** `YYYY-MM-DD` of an instant, in Córdoba. */
export const localDay = (instant: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(instant);

export const today = () => localDay(new Date());

/** "12 nov" for a `YYYY-MM-DD` date. */
export function shortDate(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]}`;
}

/** "12/11/2026" for a `YYYY-MM-DD` date. */
export const longDate = (day: string) => day.split("-").reverse().join("/");

export function editedLabel(editedAt: string, now = new Date()): string {
  const day = localDay(new Date(editedAt));
  return day === localDay(now) ? "Editada hoy" : `Editada el ${shortDate(day)}`;
}

const PER: Record<ComparisonUnit, string> = {
  kg: "por kilo",
  l: "por litro",
  unit: "por unidad",
  m: "por metro",
};

/** "$ 2.480,00 por litro" */
export const formatUnitPrice = ({ price, per }: UnitPrice) => `${formatMoney(price)} ${PER[per]}`;

/** "1 paquete", "2 unidades". */
export function quantityLabel(quantity: number, measure: string | null): string {
  const name = (measure ?? "Unidad").toLowerCase();
  const many = name.endsWith("s") ? name : `${name}${name.endsWith("d") ? "es" : "s"}`;
  return `${formatNumber(quantity)} ${quantity === 1 ? name : many}`;
}

/**
 * "$ 2.480,00 por litro" when the name says the size, "… c/u" when it does not,
 * or when a chosen product (maybe of another size) set the price.
 */
export function measurePrice(item: Pick<Item, "name" | "unitPrice" | "matched">): string | null {
  if (item.unitPrice === null) return null;
  const perUnit = item.matched
    ? null
    : pricePerBaseUnit(item.unitPrice, parseSizeFromName(item.name));
  return perUnit ? formatUnitPrice(perUnit) : `${formatMoney(item.unitPrice)} c/u`;
}

export const subtotal = (item: Pick<Item, "quantity" | "unitPrice">) =>
  item.quantity * (item.unitPrice ?? 0);

export const total = (items: Pick<Item, "quantity" | "unitPrice">[]) => items.reduce((sum, item) => sum + subtotal(item), 0);

export const personShare = (items: Item[], person: Person) =>
  items.reduce((sum, item) => sum + (item.split[person.id] ?? 0) * (item.unitPrice ?? 0), 0);

/** "Ana Gómez" → "AG". */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
