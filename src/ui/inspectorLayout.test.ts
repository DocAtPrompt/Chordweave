import { describe, expect, it } from "vitest";
import {
  DISPLAY_MAX, INSPECTOR_THREE, INSPECTOR_TWO, KEYS_MIN, VIEWS_GAP, inspectorArrangement, inspectorColumns,
} from "./inspectorLayout";

// Inspektor in drei Spalten: „Was ist das?“ · „Ändern“ · „Anschauen“; bei weniger Inhaltsbreite zwei Spalten (links
// „Was ist das?“ über „Ändern“) bzw. untereinander. In einer Spalte stehen Klaviatur und zweite Darstellung erst
// nebeneinander, wenn die Klaviatur ≥ 10 px je weißer Taste behält.
const raw = import.meta.glob<string>(
  ["/src/ui/Inspector.svelte", "/src/ui/Keyboard.svelte", "/src/ui/InspectorDisplay.svelte", "/src/app.css"],
  { query: "?raw", import: "default", eager: true },
);
const inspector = raw["/src/ui/Inspector.svelte"];
const keyboard = raw["/src/ui/Keyboard.svelte"];
const display = raw["/src/ui/InspectorDisplay.svelte"];

const px = (re: RegExp, src: string): number[] => {
  const m = src.match(re);
  if (!m) throw new Error(`nicht gefunden: ${re}`);
  return m.slice(1).map(Number);
};

describe("Inspektor-Spalten", () => {
  it("Schwellen: drei Spalten ab INSPECTOR_THREE, zwei ab INSPECTOR_TWO, sonst eine", () => {
    expect(inspectorColumns(0)).toBe(1);
    expect(inspectorColumns(INSPECTOR_TWO - 1)).toBe(1);
    expect(inspectorColumns(INSPECTOR_TWO)).toBe(2);
    expect(inspectorColumns(INSPECTOR_THREE - 1)).toBe(2);
    expect(inspectorColumns(INSPECTOR_THREE)).toBe(3);
    expect(inspectorColumns(1800)).toBe(3);
    expect(inspectorColumns(Number.NaN)).toBe(1);
  });

  it("typische Breiten: 1280 (mittel, Reiterbereich) zwei Spalten, 1920 und 2560 (breit, unter der Timeline) drei", () => {
    // Inhaltsbreite ≈ Fenster − Rand der App (24) − Palette (360) − Trenner (8) − Rahmen/Innenabstand des Panels (26)
    expect(inspectorColumns(1280 - 24 - 360 - 8 - 26)).toBe(2);
    // breit: zusätzlich Seitenleiste (340) und ein zweiter Trenner
    expect(inspectorColumns(1440 - 24 - 360 - 340 - 16 - 26)).toBe(2);
    expect(inspectorColumns(1920 - 24 - 360 - 340 - 16 - 26)).toBe(3);
    expect(inspectorColumns(2560 - 24 - 360 - 340 - 16 - 26)).toBe(3);
    // schmal (eine Spalte, volle Breite)
    expect(inspectorColumns(900 - 24 - 26)).toBe(2);
    expect(inspectorColumns(560)).toBe(1);
  });

  it("Klaviatur und zweite Darstellung nebeneinander nur einspaltig und ab 36 × 10 px + zweite Darstellung + Abstand", () => {
    const [low] = px(/low = (\d+)/, keyboard);
    const [high] = px(/high = (\d+)/, keyboard);
    let whites = 0;
    for (let m = low; m <= high; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites++;
    expect(whites).toBe(36);
    expect(KEYS_MIN).toBe(whites * 10);
    const [secondMax] = px(/\.display \{[^}]*max-width: (\d+)px/, display);
    expect(DISPLAY_MAX).toBe(secondMax);
    const side = KEYS_MIN + DISPLAY_MAX + VIEWS_GAP;
    expect(inspectorArrangement(side - 1)).toEqual({ columns: 1, sideBySide: false });
    expect(inspectorArrangement(side)).toEqual({ columns: 1, sideBySide: true });
    // in zwei bzw. drei Spalten steht die zweite Darstellung unter der Klaviatur
    expect(inspectorArrangement(INSPECTOR_TWO).sideBySide).toBe(false);
    expect(inspectorArrangement(INSPECTOR_THREE + 400).sideBySide).toBe(false);
    expect(INSPECTOR_TWO).toBeGreaterThan(side);
    // CSS der nebeneinander stehenden Ansichten: zweite Spalte höchstens so breit wie die Darstellung, Abstand wie hier
    const [, colMax] = px(/\.views\.side \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\((\d+)px, (\d+)px\)/, inspector);
    expect(colMax).toBeLessThanOrEqual(DISPLAY_MAX);
    const [gap] = px(/\.views \{[^}]*gap: (\d+)px/, inspector);
    expect(gap).toBe(VIEWS_GAP);
  });

  it("Mindestbreiten der Spalten passen in die Schwellen (CSS des Inspektors)", () => {
    // „Ändern“ begrenzt, „Anschauen“ nimmt den Rest
    const three = px(/\.cols-3 \{[^}]*grid-template-columns: minmax\((\d+)px, \d+px\) minmax\((\d+)px, \d+px\) minmax\((\d+)px, 1fr\)/, inspector);
    const two = px(/\.cols-2 \{[^}]*grid-template-columns: minmax\((\d+)px, 1fr\) minmax\((\d+)px, \d+px\)/, inspector);
    // Spaltenabstand als Token: Wert aus app.css
    const [gapToken] = inspector.match(/\.grid \{[^}]*column-gap: var\(--(sp-\d)\)/)?.slice(1) ?? [];
    expect(gapToken).toBe("sp-4");
    const [colGap] = px(new RegExp(`--${gapToken}: (\\d+)px`), raw["/src/app.css"]);
    expect(three.reduce((a, b) => a + b, 0) + 2 * colGap).toBeLessThanOrEqual(INSPECTOR_THREE);
    expect(two.reduce((a, b) => a + b, 0) + colGap).toBeLessThanOrEqual(INSPECTOR_TWO);
    // die Klaviatur-Spalte behält ≥ 330 px (≈ 9 px je weißer Taste)
    expect(three[2]).toBeGreaterThanOrEqual(330);
    expect(two[1]).toBeGreaterThanOrEqual(330);
  });

  it("tiefe Bässe sichtbar: der Inspektor richtet den Bereich der Klaviatur an den Tönen aus (keyboardRange)", () => {
    expect(inspector).toMatch(/keyboardRange\(notes\)/);
    expect(inspector).toMatch(/<Keyboard[^>]*low=\{range\.low\}[^>]*high=\{range\.high\}/);
    expect(keyboard).toMatch(/KEYBOARD_LOW|low = 36/);
  });
});
