import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Quality } from "../../theory/chords";
import { reharmonize, type ReharmRule } from "../../theory/reharm";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { reharmReasonText, reharmText } from "./reharm";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ch = (root: string, q: Quality = "maj") => makeChord(root, q);
const II_V_I = [ch("D", "m7"), ch("G", "7"), ch("C", "maj7")];
const de = makeFmt("de");
const en = makeFmt("en");

function variant(chords: Chord[], beats: number[], next: Chord | null, rule: ReharmRule, key: Key = C) {
  return reharmonize({ chords, beats, next }, key).find((v) => v.rule === rule)!;
}

describe("reharmText", () => {
  it("Tritonus-Substitution", () => {
    const v = variant(II_V_I, [4, 4, 4], null, "tritoneSub");
    expect(reharmText(de, v)).toBe("D♭7 ersetzt G7 (Tritonus-Substitut, gemeinsamer Tritonus F–B)");
    expect(reharmText(en, v)).toBe("D♭7 replaces G7 (tritone substitution, shared tritone F–B)");
    const b = variant([ch("D#", "7"), ch("G#", "m7")], [4, 4], null, "tritoneSub", { tonic: "B", scale: "major" });
    expect(reharmText(de, b)).toContain("gemeinsamer Tritonus C♯–G");
  });

  it("ii–V und ergänzte Kadenz", () => {
    expect(reharmText(de, variant([ch("C", "maj7"), ch("F", "maj7")], [4, 4], null, "insertIIV"))).toBe("Gm7–C7 führt als ii–V nach Fmaj7");
    expect(reharmText(en, variant([ch("C", "maj7"), ch("F", "maj7")], [4, 4], null, "insertIIV"))).toBe("Gm7–C7 leads to Fmaj7 as a ii–V");
    expect(reharmText(de, variant([ch("G", "7")], [4], ch("C", "maj7"), "insertIIV"))).toBe("Dm7 ergänzt die Kadenz nach Cmaj7");
    expect(reharmText(en, variant([ch("D", "m7")], [4], ch("C", "maj7"), "insertIIV"))).toBe("G7 completes the cadence to Cmaj7");
  });

  it("Modal Interchange mit Dur/Moll", () => {
    const v = variant([ch("C", "maj7"), ch("F", "maj7"), ch("G", "7")], [4, 4, 4], null, "modalInterchange");
    expect(reharmText(de, v)).toBe("Fm7 statt Fmaj7 (aus C-Moll)");
    expect(reharmText(en, v)).toBe("Fm7 instead of Fmaj7 (from C minor)");
    const m = variant([ch("A", "m7"), ch("D", "m7")], [4, 4], null, "modalInterchange", Am);
    expect(reharmText(de, m)).toBe("D7 statt Dm7 (aus A-Dur)");
    expect(reharmText(en, m)).toBe("D7 instead of Dm7 (from A major)");
  });

  it("mehrere Gründe mit „; “ verbunden", () => {
    const v = variant([ch("A", "m"), ch("D", "m"), ch("C")], [4, 4, 4], null, "modalInterchange");
    expect(reharmText(de, v)).toBe("A♭ statt Am (aus C-Moll); D° statt Dm (aus C-Moll)");
  });

  it("chromatische Annäherung", () => {
    const v = variant([ch("D", "m7")], [4], ch("C", "maj7"), "chromaticApproach");
    expect(reharmText(de, v)).toBe("D♭7 nähert sich Cmaj7 chromatisch von oben");
    expect(reharmText(en, v)).toBe("D♭7 approaches Cmaj7 chromatically from above");
  });

  it("Coltrane", () => {
    const v = variant(II_V_I, [4, 4, 4], null, "coltrane");
    expect(reharmText(de, v)).toBe("Großterz-Zyklus C – A♭ – E – C, je über die eigene Dominante");
    expect(reharmText(en, v)).toBe("Major-third cycle C – A♭ – E – C, each via its own dominant");
    expect(reharmReasonText(de, { kind: "coltrane", tonic: "Db", flatSix: "A", three: "F" })).toContain("D♭ – A – F – D♭");
  });
});
