import { describe, expect, it } from "vitest";
import { makeChord } from "./chords";
import { voiceChord } from "./voicing";
import { voiceLead, voiceLeadingCost } from "./voiceLeading";

describe("voiceLeadingCost", () => {
  it("summiert Halbtonbewegungen", () => {
    expect(voiceLeadingCost([60, 64, 67], [60, 65, 69])).toBe(3);
  });
  it("bestraft Quintparallelen", () => {
    expect(voiceLeadingCost([60, 67], [62, 69])).toBe(4 + 6);
  });
  it("bestraft unterschiedliche Stimmenzahl", () => {
    expect(voiceLeadingCost([55, 59, 62, 65], [60, 64, 67])).toBe(1 + 2 + 2 + 2);
  });
});

describe("voiceLead", () => {
  it("wählt die nächstliegende Umkehrung", () => {
    const f = voiceLead([60, 64, 67], makeChord("F", "maj"));
    expect(voiceChord(f)).toEqual([60, 65, 69]);
  });
  it("löst G7 glatt nach C auf", () => {
    const c = voiceLead([55, 59, 62, 65], makeChord("C", "maj"));
    expect(voiceChord(c)).toEqual([60, 64, 67]);
  });
  it("lässt Akkorde ohne Vorgänger unverändert", () => {
    const chord = makeChord("C", "maj");
    expect(voiceLead([], chord)).toBe(chord);
  });
  it("bleibt im Lagenbereich", () => {
    const r = voiceLead([84, 88, 91], makeChord("C", "maj"), { low: 48, high: 72 });
    const notes = voiceChord(r);
    expect(notes[0]).toBeGreaterThanOrEqual(48);
    expect(notes[notes.length - 1]).toBeLessThanOrEqual(72);
  });
});

describe("voiceLead – Lagenbereich-Fallback", () => {
  it("wählt die geringste Bereichsverletzung, wenn nichts passt", () => {
    const range = { low: 60, high: 70 };
    const chord = makeChord("C", "maj7", { voicing: "spread" });
    const violation = (n: number[]) => Math.max(0, range.low - n[0]) + Math.max(0, n[n.length - 1] - range.high);
    const notes = voiceChord(voiceLead([72, 76, 79, 84], chord, range));
    expect(notes).not.toEqual([48, 67, 71, 76]);
    for (let octave = 2; octave <= 6; octave++) {
      expect(violation(notes)).toBeLessThanOrEqual(violation(voiceChord({ ...chord, octave })));
    }
  });
});
