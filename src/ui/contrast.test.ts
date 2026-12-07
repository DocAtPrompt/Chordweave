import { describe, expect, it } from "vitest";
import css from "../app.css?raw";

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Block fehlt: ${selector}`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const dark = block(":root");
const light = { ...dark, ...block(':root[data-theme="light"]') };

function rgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`keine Hex-Farbe: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** [Vordergrund, Hintergrund, Mindestkontrast]: Text 4,5 : 1, Signalfarben/Linien 3 : 1. */
const PAIRS: [string, string, number][] = [
  ["text", "bg", 4.5], ["text", "panel", 4.5], ["text", "panel-2", 4.5],
  ["muted", "panel", 4.5], ["muted", "bg", 4.5], ["muted", "panel-2", 4.5],
  ["accent", "panel", 3],
  ["cat-diatonic-fg", "cat-diatonic-bg", 4.5], ["cat-borrowed-fg", "cat-borrowed-bg", 4.5],
  ["cat-dominant-fg", "cat-dominant-bg", 4.5], ["cat-chromatic-fg", "cat-chromatic-bg", 4.5],
  ["danger", "panel", 3], ["warn", "panel", 3], ["ok", "panel", 3],
  ["danger-soft", "panel", 4.5], ["danger-soft", "panel-2", 4.5],
  ["key-label", "key-white", 4.5], ["playhead", "panel", 3],
  // Stimmführung: Rufzeichen (Text in Panel-Farbe auf Warnfarbe), Kennzahl „besser“/„schlechter“ als Text
  ["panel", "warn", 4.5], ["ok", "panel", 4.5],
  // Stil „Studio“: Text auf Erhöhung und in Eingabefeldern
  ["text", "panel-3", 4.5], ["muted", "panel-3", 4.5], ["text", "field", 4.5], ["muted", "field", 4.5],
  // Akzent als Fläche bzw. Linie (≥ 3), Text auf dem Akzent und Akzent als Text (≥ 4,5)
  ["accent", "panel-2", 3], ["accent", "bg", 3], ["accent", "field", 3],
  ["accent-text", "accent", 4.5], ["accent-text", "accent-hover", 4.5],
  ["accent-ink", "panel", 4.5], ["accent-ink", "panel-2", 4.5], ["accent-ink", "field", 4.5],
  // Bedeutungsfarben als Text auf Flächen (≥ 4,5)
  ["rec", "panel", 4.5], ["rec", "panel-2", 4.5],
  ["key-change", "panel", 4.5], ["key-change", "panel-2", 4.5],
  ["meter-change", "panel", 4.5], ["meter-change", "panel-2", 4.5],
  ["fn-t", "panel", 4.5], ["fn-s", "panel", 4.5], ["fn-d", "panel", 4.5], ["fn-none", "panel", 4.5],
  ["fn-t", "panel-2", 4.5], ["fn-s", "panel-2", 4.5], ["fn-d", "panel-2", 4.5],
  ["friction", "panel", 4.5], ["friction", "panel-2", 4.5],
  // … und als Linie bzw. Fläche (≥ 3): Melodiespur, Bass im Pattern-Raster, gespielte Töne
  ["friction", "panel-2", 3], ["rec", "panel-2", 3], ["bass", "panel-2", 3], ["bass", "field", 3], ["friction", "field", 3], ["rec", "field", 3], ["playhead", "field", 3],
  ["played-line", "panel", 3], ["played-line", "panel-2", 3], ["playhead", "panel-2", 3],
  ["key-on", "key-white", 3], ["key-on-black", "key-black", 3], ["key-played-line", "key-black", 3],
  // Bass-Taste der Klaviatur (Nicht-Text ≥ 3; --bass auf weißer Taste hatte dunkel nur 1,86 : 1)
  ["bass-key-white", "key-white", 3], ["bass-key-black", "key-black", 3],
  // Gerade aufgenommene Noten (Melodiespur) und Marke der Schritt-Eingabe
  ["rec-soft", "field", 3], ["warn", "field", 3],
  // „!“ des Bass-Vorschlags im Inspektor als Text auf --panel-2 (Hinweisfarbe wie in der Timeline)
  ["warn", "panel-2", 4.5],
  // Funktionen und Reibung als Text auf den Kategorie-Flächen (Quintenzirkel, Timeline)
  ...(["diatonic", "borrowed", "dominant"] as const).flatMap((c): [string, string, number][] => [
    ["fn-t", `cat-${c}-bg`, 4.5], ["fn-s", `cat-${c}-bg`, 4.5], ["fn-d", `cat-${c}-bg`, 4.5],
  ]),
  ...(["diatonic", "borrowed", "dominant", "chromatic"] as const).map((c): [string, string, number] => ["friction", `cat-${c}-bg`, 4.5]),
  // Fokusring des Rufzeichens: Lücke in Panel-Farbe am Warnkreis (Paar „panel auf warn“ oben), Ring in Textfarbe auf
  // dem Akkordblock
  ...(["diatonic", "borrowed", "dominant", "chromatic"] as const).map((c): [string, string, number] => ["text", `cat-${c}-bg`, 3]),
];

/** Farbe als RGB 0–255 (Hex-Variable). */
function rgbOf(vars: Record<string, string>, name: string): [number, number, number] {
  return rgb(vars[name]);
}

/** `color-mix(in srgb, fg p%, bg)` als Hex (getönte Flächen: Fähnchen, Pillen, Hover). */
function mix(vars: Record<string, string>, fg: string, percent: number, bg: string): string {
  const a = rgbOf(vars, fg);
  const b = rgbOf(vars, bg);
  const p = percent / 100;
  return `#${a.map((v, i) => Math.round(v * p + b[i] * (1 - p)).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Text bzw. Linien auf getönten Flächen (`color-mix`): [Name, Vordergrund, Anteil %, Farbe der Tönung, Untergrund,
 * Mindestkontrast].
 */
const MIXED: [string, string, number, string, string, number][] = [
  // Fähnchen der Timeline (Text auf 10 % der eigenen Farbe über dem Panel)
  ["Tonart-Fähnchen", "key-change", 10, "key-change", "panel", 4.5],
  ["Taktart-Fähnchen", "meter-change", 10, "meter-change", "panel", 4.5],
  // … beim Hover bzw. offenem Fenster 12 % (mit 20 % nur 4,1–4,4 : 1)
  ["Tonart-Fähnchen Hover", "key-change", 12, "key-change", "panel", 4.5],
  ["Taktart-Fähnchen Hover", "meter-change", 12, "meter-change", "panel", 4.5],
  // N.C.-Text auf der Schraffur (10 % --muted über --panel-2; mit 16 % dunkel nur 4,15 : 1)
  ["N.C. auf der Schraffur", "muted", 10, "muted", "panel-2", 4.5],
  // Umschalter an (.pill.on, Loop an, Kategorie an): Akzent-Text auf --accent-soft (15 %) über Panel bzw. Erhöhung
  [".pill.on / Loop an", "accent-ink", 15, "accent", "panel", 4.5],
  [".pill.on auf Erhöhung", "accent-ink", 15, "accent", "panel-2", 4.5],
  // ■ Stop der Aufnahme beim Hover (12 % Aufnahme-Rot über dem Eingabefeld-Ton)
  ["■ Stop beim Hover", "rec", 12, "rec", "field", 4.5],
  // Menü-Eintrag beim Hover/Fokus
  ["Menü-Eintrag", "text", 15, "accent", "panel-2", 4.5],
];

/** CIE76-Abstand (Lab) zweier Farben – Unterscheidbarkeit von Bedeutungsfarben. */
function deltaE(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

describe.each([["dunkel", dark], ["hell", light]] as const)("Kontrast %s", (_, vars) => {
  it.each(PAIRS)("%s auf %s", (fg, bg, min) => {
    expect(contrast(vars[fg], vars[bg])).toBeGreaterThanOrEqual(min);
  });
  it.each(MIXED)("%s: %s auf getönter Fläche", (_name, fg, percent, tint, bg, min) => {
    expect(contrast(vars[fg], mix(vars, tint, percent, bg))).toBeGreaterThanOrEqual(min);
  });
  it("gerade aufgenommene Noten unterscheidbar von Reibungs-Noten (ΔE ≥ 20)", () => {
    expect(deltaE(vars["rec-soft"], vars.friction)).toBeGreaterThanOrEqual(20);
  });
});

describe("Bedeutungsfarben hell", () => {
  it("Warnfarbe deutlich vom Akzent verschieden (ΔE ≥ 20)", () => {
    expect(deltaE(light.warn, light.accent)).toBeGreaterThanOrEqual(20);
  });
});

describe("Paarliste", () => {
  it("ohne doppelte Paare", () => {
    const keys = PAIRS.map((p) => p.join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
