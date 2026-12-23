/** Colour themes for the signed-in portal. Presentation only. */
export const THEME_STORAGE_KEY = "portal:theme";
export const THEMES = [
  { id: "classic", name: "Classic Green" },
  { id: "dark-green", name: "Dark Green" },
  { id: "ocean", name: "Ocean" },
  { id: "midnight", name: "Midnight" },
  { id: "rose", name: "Rose Pink" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const DEFAULT_THEME: ThemeId = "classic";

export function parseTheme(value: unknown): ThemeId {
  return THEMES.find((t) => t.id === value)?.id ?? DEFAULT_THEME;
}
export function themeName(id: ThemeId): string {
  return THEMES.find((t) => t.id === id)?.name ?? THEMES[0].name;
}
/** Saved theme; any missing, unknown or unreadable value gives Classic Green. */
export function readStoredTheme(): ThemeId {
  try {
    return parseTheme(globalThis.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}
/** Runs while the HTML loads, so a saved theme shows before React starts. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(${JSON.stringify(THEMES.map((t) => t.id))}.indexOf(t)>-1)document.documentElement.dataset.theme=t}catch(e){}`;
/** Returns false when the browser refuses storage (private mode, quota). */
export function writeStoredTheme(id: ThemeId): boolean {
  try {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, id);
    return true;
  } catch {
    return false;
  }
}
