import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, defaultLocale, parseUiSettings, resolveTheme } from "./uiSettings";

describe("defaultLocale", () => {
  it("nimmt Deutsch, wenn die erste Systemsprache deutsch ist", () => {
    expect(defaultLocale(["de-AT", "en-US"])).toBe("de");
    expect(defaultLocale(["de"])).toBe("de");
  });
  it("nimmt sonst Englisch", () => {
    expect(defaultLocale(["en-US", "de-DE"])).toBe("en");
    expect(defaultLocale(["fr"])).toBe("en");
    expect(defaultLocale([])).toBe("en");
    expect(defaultLocale(["dex"])).toBe("en");
  });
});

const DEFAULTS_5B = {
  inspectorView: "staff",
  leftHanded: false,
  leadsheet: { notation: "slashes", melodyNotation: "melody", analysis: true, grips: "none" },
  textExport: { format: "bars", ascii: false },
  view: DEFAULT_VIEW,
  recordKind: "chords",
};

describe("parseUiSettings", () => {
  it("liest gültige Werte", () => {
    expect(parseUiSettings('{"locale":"en","theme":"light"}', ["de"])).toEqual({ locale: "en", theme: "light", ...DEFAULTS_5B });
  });
  it("fällt pro Feld auf den Standard zurück", () => {
    expect(parseUiSettings('{"locale":"fr","theme":"dark"}', ["de-DE"])).toMatchObject({ locale: "de", theme: "dark" });
    expect(parseUiSettings('{"locale":"de","theme":"blau"}', ["en"])).toMatchObject({ locale: "de", theme: "auto" });
  });
  it("übersteht Unlesbares und Fremdes", () => {
    for (const raw of [null, "", "{kaputt", "[]", "42", "null"]) {
      expect(parseUiSettings(raw, ["en"])).toEqual({ locale: "en", theme: "auto", ...DEFAULTS_5B });
    }
  });
});

describe("parseUiSettings – Darstellung und Export", () => {
  it("liest gültige Werte", () => {
    const raw = JSON.stringify({
      inspectorView: "ukulele", leftHanded: true,
      leadsheet: { notation: "voicings", analysis: false, grips: "guitar" },
      textExport: { format: "chordpro", ascii: true },
    });
    expect(parseUiSettings(raw, ["de"])).toEqual({
      locale: "de", theme: "auto", inspectorView: "ukulele", leftHanded: true,
      leadsheet: { notation: "voicings", melodyNotation: "melody", analysis: false, grips: "guitar" },
      textExport: { format: "chordpro", ascii: true },
      view: DEFAULT_VIEW,
      recordKind: "chords",
    });
  });

  it("prüft jedes Feld einzeln, auch in den Unterobjekten", () => {
    const raw = JSON.stringify({
      inspectorView: "banjo", leftHanded: "ja",
      leadsheet: { notation: "voicings", analysis: "nein", grips: 3 },
      textExport: { format: "pdf", ascii: true },
    });
    expect(parseUiSettings(raw, ["de"])).toMatchObject({
      inspectorView: "staff", leftHanded: false,
      leadsheet: { notation: "voicings", analysis: true, grips: "none" },
      textExport: { format: "bars", ascii: true },
    });
  });

  it("Unterobjekte falschen Typs → Standards", () => {
    for (const bad of [null, [], "x", 1]) {
      const r = parseUiSettings(JSON.stringify({ leadsheet: bad, textExport: bad }), ["de"]);
      expect(r.leadsheet).toEqual(DEFAULTS_5B.leadsheet);
      expect(r.textExport).toEqual(DEFAULTS_5B.textExport);
    }
  });

  it("geerbte Namen wie „toString“ gelten nicht als gültiger Wert", () => {
    expect(parseUiSettings('{"inspectorView":"toString"}', ["de"]).inspectorView).toBe("staff");
  });
});

describe("resolveTheme", () => {
  it("gibt feste Wahl zurück", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("folgt bei auto dem System, ohne Angabe dunkel", () => {
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", null)).toBe("dark");
  });
});

describe("Leadsheet-Art mit Melodie", () => {
  it("gemerkte Wahl je Fall; „mit Melodie“ nie ohne Melodie; ungültige Werte → Vorgaben", async () => {
    const { leadsheetNotation, leadsheetNotations } = await import("./uiSettings");
    const s = parseUiSettings(JSON.stringify({ leadsheet: { notation: "melody", melodyNotation: "voicings" } }), ["de"]).leadsheet;
    expect(s.notation).toBe("slashes");
    expect(s.melodyNotation).toBe("voicings");
    expect(leadsheetNotation(s, true)).toBe("voicings");
    expect(leadsheetNotation({ notation: "melody", melodyNotation: "melody" }, false)).toBe("slashes");
    expect(leadsheetNotation(parseUiSettings(null, ["de"]).leadsheet, true)).toBe("melody");
    expect(leadsheetNotations(true)).toEqual(["melody", "slashes", "voicings"]);
    expect(leadsheetNotations(false)).toEqual(["slashes", "voicings"]);
  });
});

describe("Ansicht der Werkbank", () => {
  it("Vorgabe: alles sichtbar, Pattern-Editor eingeklappt, Standardmaße, erste Reiter", () => {
    expect(DEFAULT_VIEW).toEqual({
      palette: true, side: true, pattern: true, patternExpanded: false,
      paletteWidth: null, sideWidth: null, timelineHeight: null,
      tabs: { medium: "inspector", narrow: "palette" }, sideTab: "suggest",
      zoom: 36, zoomFit: false,
    });
    expect(parseUiSettings(null, ["de"]).view).toEqual(DEFAULT_VIEW);
  });

  it("liest gültige Werte", () => {
    const view = {
      palette: false, side: true, pattern: false, patternExpanded: true,
      paletteWidth: 420, sideWidth: 300, timelineHeight: 350,
      tabs: { medium: "side", narrow: "inspector" }, sideTab: "melody",
      zoom: 64, zoomFit: true,
    };
    expect(parseUiSettings(JSON.stringify({ view }), ["de"]).view).toEqual(view);
  });

  it("prüft Feld für Feld: Ungültiges und Unbekanntes → Vorgabe", () => {
    const view = {
      palette: "ja", side: 0, pattern: false, patternExpanded: null,
      paletteWidth: "breit", sideWidth: -20, timelineHeight: Number.MAX_SAFE_INTEGER,
      tabs: { medium: "palette", narrow: "toString" }, sideTab: "mixer", extra: 1,
      zoom: 40, zoomFit: "ja",
    };
    expect(parseUiSettings(JSON.stringify({ view }), ["de"]).view).toEqual({ ...DEFAULT_VIEW, pattern: false });
  });

  it("Maße werden gerundet; außerhalb der groben Grenzen → Standardmaß", () => {
    const r = parseUiSettings(JSON.stringify({ view: { paletteWidth: 333.6, sideWidth: 99999, timelineHeight: 10 } }), ["de"]).view;
    expect(r.paletteWidth).toBe(334);
    expect(r.sideWidth).toBeNull();
    expect(r.timelineHeight).toBeNull();
  });

  it("Zoom der Timeline: nur die Stufen 24 · 36 · 48 · 64, sonst Vorgabe 36; Einpassen nur als Wahrheitswert", () => {
    const zoomOf = (v: unknown) => parseUiSettings(JSON.stringify({ view: { zoom: v } }), ["de"]).view.zoom;
    expect([24, 36, 48, 64].map(zoomOf)).toEqual([24, 36, 48, 64]);
    for (const bad of [0, 23, 36.5, 100, "48", null, [], {}]) expect(zoomOf(bad)).toBe(36);
    const fitOf = (v: unknown) => parseUiSettings(JSON.stringify({ view: { zoomFit: v } }), ["de"]).view.zoomFit;
    expect([fitOf(true), fitOf(false), fitOf(1), fitOf("true")]).toEqual([true, false, false, false]);
  });

  it("Unterobjekte falschen Typs → Vorgaben", () => {
    for (const bad of [null, [], "x", 1]) {
      expect(parseUiSettings(JSON.stringify({ view: bad }), ["de"]).view).toEqual(DEFAULT_VIEW);
      expect(parseUiSettings(JSON.stringify({ view: { tabs: bad } }), ["de"]).view.tabs).toEqual(DEFAULT_VIEW.tabs);
    }
  });
});

describe("parseUiSettings – Aufnahme-Art", () => {
  it("Vorgabe Akkorde; Melodie wird gemerkt; Ungültiges → Vorgabe", () => {
    expect(parseUiSettings(null, ["de"]).recordKind).toBe("chords");
    expect(parseUiSettings('{"recordKind":"melody"}', ["de"]).recordKind).toBe("melody");
    for (const bad of ['"drums"', "1", "null", '["melody"]', '"toString"']) {
      expect(parseUiSettings(`{"recordKind":${bad}}`, ["de"]).recordKind).toBe("chords");
    }
  });
});
