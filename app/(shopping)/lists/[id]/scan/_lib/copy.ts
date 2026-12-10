import { formatMoney, formatNumber, localDay } from "../../../_lib/format";
import type { Store } from "../../../_lib/model";
import type { CartChange, SeenPrice } from "./model";

/** Spanish (Argentina, voseo) copy for the scanner. */

export const STORE_NAMES: Record<Store, string> = { dino: "Dino", carrefour: "Carrefour" };

const other = (store: Store): Store => (store === "dino" ? "carrefour" : "dino");

/** "de hoy", "de ayer", "de hace 3 días", "de hace 2 semanas". */
export function age(seenAt: string, now = new Date()): string {
  const day = (instant: Date) => Date.parse(localDay(instant));
  const days = Math.max(0, Math.round((day(now) - day(new Date(seenAt))) / 86_400_000));
  if (days === 0) return "de hoy";
  if (days === 1) return "de ayer";
  return days < 14 ? `de hace ${days} días` : `de hace ${Math.floor(days / 7)} semanas`;
}

/** What is known online, saying so when the store the user is in has no price. */
export function priceHint(
  prices: Partial<Record<Store, SeenPrice>>,
  store: Store,
  now = new Date(),
): string {
  const online = (where: Store, seen: SeenPrice) =>
    `Precio online en ${STORE_NAMES[where]}: ${formatMoney(seen.price)}, ${age(seen.seenAt, now)}.`;
  const here = prices[store];
  if (here) return online(store, here);
  const missing = `Todavía no tenemos el precio de ${STORE_NAMES[store]}.`;
  const there = prices[other(store)];
  return there ? `${missing} ${online(other(store), there)}` : missing;
}

export function savedMessage({ line, addedItem }: CartChange): string {
  if (addedItem) return `${line.name} en el carrito y agregado a tu lista.`;
  if (line.itemId) return `${line.name} en el carrito y marcado en tu lista.`;
  return `${line.name} en el carrito.`;
}

/** "2.650,00", as it is typed in the price field. */
export const priceText = (price: number) => formatMoney(price).replace(/^\$ /, "");

/** "Fideos 500 g × 2" */
export const lineLabel = (name: string, quantity: number) =>
  quantity === 1 ? name : `${name} × ${formatNumber(quantity)}`;
