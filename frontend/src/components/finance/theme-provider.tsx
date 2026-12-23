"use client";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  DEFAULT_THEME,
  parseTheme,
  THEME_STORAGE_KEY,
  readStoredTheme,
  writeStoredTheme,
  type ThemeId,
} from "@/lib/theme";

type ThemeContextValue = {
  /** The saved theme. */
  saved: ThemeId;
  /** What the page shows right now: a preview if one is open, else saved. */
  active: ThemeId;
  preview: (id: ThemeId) => void;
  /** Return to the saved theme without saving. */
  revert: () => void;
  apply: (id: ThemeId) => void;
};
const noop = () => undefined;
const CHANGED = "portal-theme-change";
function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === THEME_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGED, onChange);
  };
}
const ThemeContext = createContext<ThemeContextValue>({
  saved: DEFAULT_THEME,
  active: DEFAULT_THEME,
  preview: noop,
  revert: noop,
  apply: noop,
});
export const useTheme = () => useContext(ThemeContext);

/**
 * Mount in the portal layout only. Sets data-theme on <html> (dialogs render
 * outside the page) and removes it again when the portal unmounts, so the
 * landing page and every sign-in page stay Classic Green.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const stored = useSyncExternalStore(
    subscribe,
    readStoredTheme,
    () => DEFAULT_THEME,
  );
  // Saving can fail (blocked storage); keep the choice for this visit anyway.
  const [session, setSession] = useState<ThemeId | null>(null);
  const saved = session ?? stored;
  const [previewing, setPreviewing] = useState<ThemeId | null>(null);
  const active = previewing ?? saved;
  useLayoutEffect(() => {
    // While hydrating, `active` is still Classic; read the saved value directly.
    document.documentElement.dataset.theme =
      previewing ?? session ?? readStoredTheme();
  }, [active, previewing, session]);
  useLayoutEffect(
    () => () => {
      delete document.documentElement.dataset.theme;
    },
    [],
  );
  const preview = useCallback(
    (id: ThemeId) => setPreviewing(parseTheme(id)),
    [],
  );
  const revert = useCallback(() => setPreviewing(null), []);
  const apply = useCallback((id: ThemeId) => {
    const next = parseTheme(id);
    setSession(writeStoredTheme(next) ? null : next);
    window.dispatchEvent(new Event(CHANGED));
    setPreviewing(null);
  }, []);
  const value = useMemo(
    () => ({ saved, active, preview, revert, apply }),
    [saved, active, preview, revert, apply],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
