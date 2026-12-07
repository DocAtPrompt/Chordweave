import { describe, expect, it } from "vitest";
import { buildPalette, leadSequence, voiceChord, KEY_TONICS, type LeadStyle } from "../theory";
import { KEYBOARD_HIGH, KEYBOARD_LOW, keyboardRange } from "./keyboardRange";

const whites = (low: number, high: number) => {
  let n = 0;
  for (let m = low; m <= high; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) n++;
  return n;
};

// Inspektor-Klaviatur: Jazz/Pop legt den Bass bis G1 – gut 6 % der Bässe lagen unter C2 und waren unsichtbar. Der
// Bereich rückt nach unten (an den tiefsten Ton, auf C bzw. A0), bleibt 36 weiße Tasten breit (Layout-Test
// inspectorLayout: ≥ 10 px je Taste) und reicht oben, so weit die Töne gehen.
describe("Bereich der Inspektor-Klaviatur", () => {
  it("Standard C2–C7; ab einem Ton unter C2 ab dessen C (bzw. A0), weiter 36 weiße Tasten", () => {
    expect(keyboardRange([])).toEqual({ low: KEYBOARD_LOW, high: KEYBOARD_HIGH });
    expect(keyboardRange([48, 60, 64, 67])).toEqual({ low: 36, high: 96 });
    expect(keyboardRange([31, 59, 62, 67])).toEqual({ low: 24, high: 84 });
    expect(keyboardRange([22, 60])).toEqual({ low: 21, high: 81 });
    expect(whites(24, 84)).toBe(36);
    expect(whites(21, 81)).toBe(36);
    // sehr weite eigene Töne: oben erweitert statt abgeschnitten
    expect(keyboardRange([30, 90])).toEqual({ low: 24, high: 91 });
  });
  it("alle geführten Töne sichtbar (Palettenfolgen über alle Tonarten, beide Stile)", () => {
    for (const style of ["jazzPop", "classical"] as LeadStyle[]) {
      for (const tonic of KEY_TONICS) {
        const pal = buildPalette({ tonic, scale: "major" }, true).flatMap((r) => r.entries.map((e) => ({ ...e.chord, split: true as const })));
        const seq = Array.from({ length: 64 }, (_, i) => pal[(i * 5 + i * i) % pal.length]);
        for (const c of leadSequence(seq, style)) {
          const notes = voiceChord(c);
          const { low, high } = keyboardRange(notes);
          expect(Math.min(...notes)).toBeGreaterThanOrEqual(low);
          expect(Math.max(...notes)).toBeLessThanOrEqual(high);
          expect(whites(low, high)).toBe(36);
        }
      }
    }
  });
});
