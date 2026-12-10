import type { PauseReason, PricingProgress } from "@/lib/pricing/types";
import { localDay } from "./format";

/** Spanish (Argentina, voseo) copy for the pricing states. */

export function progressLabel({ done, total }: Pick<PricingProgress, "done" | "total">): string {
  return `${done} de ${total} productos con precio`;
}

export function pausedMessage(reason: PauseReason | undefined): string {
  switch (reason?.kind) {
    case "limit": {
      const minutes = reason.retryAfterMs ? Math.max(Math.ceil(reason.retryAfterMs / 60_000), 1) : undefined;
      return minutes
        ? `Llegaste al límite de búsquedas. Podés seguir en ${minutes} min; lo que ya se buscó queda guardado.`
        : "Llegaste al límite de búsquedas. Probá de nuevo más tarde; lo que ya se buscó queda guardado.";
    }
    case "unauthenticated":
      return "Tu sesión venció. Volvé a ingresar y seguí; lo que ya se buscó queda guardado.";
    case "rejected":
      return "No pudimos buscar estos productos. Revisá los nombres e intentá de nuevo.";
    case "aborted":
      return "Pausaste la búsqueda. Lo que ya se buscó queda guardado.";
    default:
      return "Se cortó la conexión. Lo que ya se buscó queda guardado.";
  }
}

/** A Dino price seen more days ago than this is marked as old. */
export const OLD_AFTER_DAYS = 7;

/** "Precio de Dino de hace 2 días", counting calendar days in Córdoba. */
export function dinoPriceAge(seenAt: string, now = new Date()): { label: string; old: boolean } {
  const day = (instant: Date) => Date.parse(localDay(instant));
  const days = Math.max(0, Math.round((day(now) - day(new Date(seenAt))) / 86_400_000));
  const when = days === 0 ? "de hoy" : days === 1 ? "de ayer" : `de hace ${days} días`;
  const old = days > OLD_AFTER_DAYS;
  return { label: `Precio de Dino ${when}${old ? " (viejo)" : ""}`, old };
}

export const NOT_SYNCED_MESSAGE = "Todavía no tenemos el precio de Dino";

export function unsyncedMessage(unsynced: number): string {
  return `${NOT_SYNCED_MESSAGE} de ${unsynced === 1 ? "1 producto" : `${unsynced} productos`}.`;
}

function failedMessage(failed: number): string {
  return failed === 1
    ? "Falta el precio de 1 producto: una tienda no respondió."
    : `Faltan los precios de ${failed} productos: una tienda no respondió.`;
}

function notSearchedMessage(pending: number): string {
  return pending === 1
    ? "Todavía no buscamos 1 producto."
    : `Todavía no buscamos ${pending} productos.`;
}

/**
 * Why the list is not fully priced. Only products a store failed on are blamed
 * on a store; ones added or renamed since the last search were never asked.
 */
export function incompleteMessage({
  failed,
  pending,
}: Pick<PricingProgress, "failed" | "pending">): string {
  return [failed > 0 && failedMessage(failed), pending > 0 && notSearchedMessage(pending)]
    .filter(Boolean)
    .join(" ");
}
