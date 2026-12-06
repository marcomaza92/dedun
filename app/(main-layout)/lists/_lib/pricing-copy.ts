import type { PauseReason, PricingProgress } from "@/lib/pricing/types";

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

export function missingMessage(missing: number): string {
  return missing === 1
    ? "Falta el precio de 1 producto: una tienda no respondió."
    : `Faltan los precios de ${missing} productos: una tienda no respondió.`;
}
