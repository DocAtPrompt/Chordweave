import { describe, expect, it } from "vitest";
import { resolveTheme, type ThemeSetting } from "./uiSettings";

const html = Object.values(import.meta.glob<string>("/index.html", { query: "?raw", import: "default", eager: true }))[0];
const boot = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";

interface Env {
  /** Gespeicherter Wert; "throw" = Speicher gesperrt. */
  stored: string | null | "throw";
  /** Ergebnis von matchMedia("(prefers-color-scheme: dark)"); undefined = matchMedia fehlt. */
  dark?: boolean;
}

/** Führt das Vorabskript aus index.html mit nachgebildetem Browser aus. */
function runBoot(env: Env): { theme?: string; lang: string } {
  const root = { dataset: {} as Record<string, string>, lang: "de" };
  const localStorage = {
    getItem: () => {
      if (env.stored === "throw") throw new Error("gesperrt");
      return env.stored;
    },
  };
  const window = env.dark === undefined ? {} : {
    matchMedia: (q: string) => ({ matches: q === "(prefers-color-scheme: dark)" ? env.dark : !env.dark }),
  };
  new Function("localStorage", "window", "document", boot)(localStorage, window, { documentElement: root });
  return { theme: root.dataset.theme, lang: root.lang };
}

describe("Theme-Vorabskript in index.html", () => {
  it("wählt dasselbe Theme wie resolveTheme", () => {
    for (const theme of ["auto", "light", "dark"] as ThemeSetting[]) {
      for (const dark of [true, false, undefined]) {
        const got = runBoot({ stored: JSON.stringify({ theme }), dark }).theme;
        expect(got, `${theme}/${dark}`).toBe(resolveTheme(theme, dark ?? null));
      }
    }
  });

  it("behandelt „no-preference“ (keine der Abfragen trifft zu) wie resolveTheme: hell", () => {
    const root = { dataset: {} as Record<string, string>, lang: "de" };
    const window = { matchMedia: () => ({ matches: false }) };
    new Function("localStorage", "window", "document", boot)({ getItem: () => null }, window, { documentElement: root });
    expect(root.dataset.theme).toBe(resolveTheme("auto", false));
  });

  it("wendet bei unlesbarem oder fehlendem Speicher die Systemeinstellung an", () => {
    for (const stored of ["{kaputt", "null", null, "throw"] as const) {
      expect(runBoot({ stored, dark: false }).theme, String(stored)).toBe("light");
      expect(runBoot({ stored, dark: true }).theme, String(stored)).toBe("dark");
      expect(runBoot({ stored }).theme, String(stored)).toBe("dark");
    }
  });

  it("setzt die gespeicherte Sprache", () => {
    expect(runBoot({ stored: '{"locale":"en"}', dark: true }).lang).toBe("en");
    expect(runBoot({ stored: '{"locale":"xx"}', dark: true }).lang).toBe("de");
  });
});
