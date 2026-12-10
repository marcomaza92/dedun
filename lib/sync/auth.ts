import { createHash, timingSafeEqual } from "node:crypto";

// Server-only. The sync endpoints have no user: the shared secret is all there is.

const digest = (value: string) => createHash("sha256").update(value).digest();

/** `Authorization: Bearer $SYNC_TOKEN`. With no token configured, nobody gets in. */
export function hasSyncToken(request: Request): boolean {
  const token = process.env.SYNC_TOKEN;
  if (!token) return false;
  const header = request.headers.get("authorization") ?? "";
  // Hashing first gives equal lengths, so the comparison takes the same time.
  return timingSafeEqual(digest(header), digest(`Bearer ${token}`));
}
