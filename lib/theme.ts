/** The values `profiles.theme` accepts. `system` follows the device. */
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

/**
 * A copy of the saved theme, so the server can render the right colours on the
 * first paint without asking the database on every request.
 */
export const THEME_COOKIE = "theme";
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

/** Value for `<html data-theme>`; undefined leaves the choice to the device. */
export function themeAttribute(value: unknown): "light" | "dark" | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}
