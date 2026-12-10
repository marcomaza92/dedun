/** Same limit as the `profiles_name_length` constraint. */
export const NAME_MAX_LENGTH = 100;

/** Trimmed and cut to the database limit; an empty name is stored as null. */
export function normalizeName(name: string): string | null {
  // Spread so an emoji is never cut in half; Postgres counts characters too.
  const cut = [...name.trim()].slice(0, NAME_MAX_LENGTH).join("").trim();
  return cut || null;
}

/** "Ana Gómez" → "AG". Empty when there is no name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => [...word][0].toLocaleUpperCase("es-AR")).join("");
}
