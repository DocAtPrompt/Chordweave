import { afterAll, describe, expect, it, vi } from "vitest";
import { UI_STORAGE_KEY } from "./uiSettings";

const mainSource = Object.values(
  import.meta.glob<string>("/src/main.ts", { query: "?raw", import: "default", eager: true }),
)[0];

describe("Spracheinstellung beim Start", () => {
  afterAll(() => vi.unstubAllGlobals());

  it("main.ts lädt die Einstellungen als ersten Import (vor App und allen Store-Modulen)", () => {
    // CRLF (Windows-Checkout ohne .gitattributes) wie LF behandeln.
    const imports = mainSource.split(/\r?\n/).filter((line) => line.startsWith("import "));
    expect(imports[0]).toBe('import "./ui/uiSettingsInit";');
  });

  it("app.css direkt danach, vor App.svelte (Komponenten-Stile folgen den globalen Regeln)", () => {
    const imports = mainSource.split(/\r?\n/).filter((line) => line.startsWith("import "));
    expect(imports[1]).toBe('import "./app.css";');
    const app = imports.findIndex((line) => line.includes("./App.svelte"));
    expect(app).toBeGreaterThan(1);
  });

  it("setzt Sprache und Theme schon beim Import, bevor später importierte Module ihre Startwerte bilden", async () => {
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k === UI_STORAGE_KEY ? '{"locale":"en","theme":"light"}' : null),
      setItem: () => {},
    });
    vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string>, lang: "de" } });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true, addEventListener: () => {} }) });

    await import("./uiSettingsInit");
    const { i18n } = await import("../i18n/locale.svelte");
    expect(i18n.locale).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dataset.theme).toBe("light");

    // Das Store-Singleton entsteht erst danach – mit Namen in der eingestellten Sprache.
    const { project } = await import("../store/project.svelte");
    expect(project.name).toBe("New progression");
    expect(project.defaultPattern.name).toBe("Sustained");
  });
});
