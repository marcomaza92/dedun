export const LOGIN_PATH = "/login";
export const DEFAULT_REDIRECT = "/lists";

/**
 * Paths that can be opened without a session. Everything else is protected.
 * `/api/cron` and `/api/sync` have no user: each handler checks its own secret
 * (`CRON_SECRET`, `SYNC_TOKEN`).
 */
const PUBLIC_PREFIXES = ["/login", "/auth", "/api/cron", "/api/sync"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Accepts only same-origin relative paths, so a crafted `?next=` can never
 * send a user to another site after sign-in.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return DEFAULT_REDIRECT;
  }
  if (isPublicPath(next.split(/[?#]/)[0])) return DEFAULT_REDIRECT;
  return next;
}
