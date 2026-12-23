import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  parseTheme,
  readStoredTheme,
  writeStoredTheme,
} from "../src/lib/theme";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}
afterEach(() => vi.unstubAllGlobals());

describe("portal theme storage", () => {
  it("uses the portal:theme key", () => {
    expect(THEME_STORAGE_KEY).toBe("portal:theme");
  });
  it("returns each saved theme", () => {
    for (const id of ["classic", "dark-green", "ocean", "midnight", "rose"]) {
      vi.stubGlobal("localStorage", fakeStorage({ "portal:theme": id }));
      expect(readStoredTheme()).toBe(id);
    }
  });
  it("falls back to classic for missing or unknown values", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(readStoredTheme()).toBe("classic");
    for (const bad of ["", "Ocean", "neon", "__proto__", "classic "]) {
      vi.stubGlobal("localStorage", fakeStorage({ "portal:theme": bad }));
      expect(readStoredTheme()).toBe(DEFAULT_THEME);
    }
    expect(parseTheme(null)).toBe("classic");
    expect(parseTheme(42)).toBe("classic");
  });
  it("falls back to classic when storage throws or does not exist", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readStoredTheme()).toBe("classic");
    vi.unstubAllGlobals();
    expect(readStoredTheme()).toBe("classic");
  });
  it("saves a theme and survives a failing write", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(writeStoredTheme("midnight")).toBe(true);
    expect(storage.data.get("portal:theme")).toBe("midnight");
    expect(readStoredTheme()).toBe("midnight");
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(writeStoredTheme("ocean")).toBe(false);
  });
});
