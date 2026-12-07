import { describe, expect, it } from "vitest";
import { pivotAnalysis } from "../../theory/analysis";
import { makeChord } from "../../theory/chords";
import { SCALES, type Key } from "../../theory/scales";
import { buildPalette } from "../../theory/palette";
import { progressionText, type TextFormat } from "../../export/text";
import type { TimelineItem } from "../../store/progression";
import { MESSAGES, makeFmt } from "../fmt";
import { keyChangeMark, keyLineText, pivotText } from "./keyChange";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const Eb: Key = { tonic: "Eb", scale: "major" };
const de = makeFmt("de");
const en = makeFmt("en");

describe("keyChangeMark", () => {
  it("ein einziger Schlüssel für den Hinweis (Timeline, Leadsheet, Text-Export)", () => {
    for (const m of Object.values(MESSAGES)) {
      expect("keyChange" in m.export.text).toBe(false);
      expect("keyChange" in m.leadsheet).toBe(false);
    }
  });
  it("Fähnchen „→ G Dur“ in beiden Sprachen, Tonart wie keyText", () => {
    expect(keyChangeMark(de, G)).toBe("→ G Dur");
    expect(keyChangeMark(en, G)).toBe("→ G major");
    expect(keyChangeMark(de, { tonic: "F#", scale: "minor" })).toBe("→ F♯ Moll");
    expect(keyChangeMark(en, { tonic: "D", scale: "dorian" })).toBe("→ D Dorian");
  });
});

describe("keyLineText", () => {
  it("geltende Tonart ohne Wechsel", () => {
    expect(keyLineText(de, Eb, null)).toBe("Tonart: E♭ Dur");
    expect(keyLineText(en, Eb, null)).toBe("Key: E♭ major");
  });
  it("Wechsel am Akkord: vorige → neue Tonart", () => {
    expect(keyLineText(de, G, C)).toBe("Tonartwechsel: C Dur → G Dur");
    expect(keyLineText(en, G, C)).toBe("Key change: C major → G major");
  });
});

describe("pivotText", () => {
  it("Doppeldeutung „vi in C Dur = ii in G Dur“", () => {
    const p = pivotAnalysis(makeChord("A", "m"), C, G)!;
    expect(pivotText(de, p, C, G)).toBe("vi in C Dur = ii in G Dur");
    expect(pivotText(en, p, C, G)).toBe("vi in C major = ii in G major");
  });
  it("Vierklänge in der Stufen-Notation der Analyse", () => {
    const p = pivotAnalysis(makeChord("E", "m7"), C, G)!;
    expect(pivotText(de, p, C, G)).toBe("iii7 in C Dur = vi7 in G Dur");
  });
});

const TEXT_FORMATS: TextFormat[] = ["bars", "barsRoman", "list", "chordpro"];

describe("Text-Export ASCII mit Tonartwechseln", () => {
  it("alle Skalen × beide Sprachen × alle Formate: nur ASCII", () => {
    const bad: string[] = [];
    for (const f of [de, en]) {
      for (const scale of SCALES) {
        const key: Key = { tonic: "F#", scale: scale.id };
        const chords = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
        const items: TimelineItem[] = [makeChord("C", "maj"), ...chords].map((chord, i) => ({ id: `i${i}`, chord, beats: 2, ...(i === 1 ? { key } : {}), ...(i === 2 ? { meter: { num: 7, den: 8 } as const } : {}) }));
        for (const format of TEXT_FORMATS) {
          const text = progressionText(items, C, { num: 4, den: 4 }, format, { ascii: true, keyChange: (k) => keyChangeMark(f, k) });
          const odd = [...new Set(text.match(/[^\x20-\x7e\n]/gu) ?? [])];
          if (odd.length) bad.push(`${f.locale} ${scale.id} ${format}: ${odd.join(" ")}`);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });
});
