import { describe, expect, it } from "vitest";
import { makeChord, type BassReason, type BassSuggestion } from "../../theory";
import { toSplit } from "../../store/leading";
import { makeFmt } from "../fmt";
import {
  bassLineText, bassSuggestionText, inversionForm, movementText, violationCounts, violationsText, voiceLeadingOptionText,
} from "./voicing";

const de = makeFmt("de");
const en = makeFmt("en");
const sugg = (reason: BassReason, inversion = 1): BassSuggestion => ({
  index: 1, inversion, before: ["C", "G", "A"], after: ["C", "B", "A"], reason, key: "k",
});

describe("Texte der Stimmführung", () => {
  it("Stil-Auswahl mit Kurzbeschreibung", () => {
    expect(voiceLeadingOptionText(de, "jazzPop")).toBe("Jazz/Pop · Terz und Septime führen");
    expect(voiceLeadingOptionText(de, "classical")).toBe("Klassisch · Satzregeln der Harmonielehre");
    expect(voiceLeadingOptionText(de, "off")).toBe("Aus · Lagen bleiben, wie gesetzt");
    expect(voiceLeadingOptionText(en, "jazzPop")).toBe("Jazz/Pop · lead the thirds and sevenths");
  });

  it("Bass-Vorschlag: „G als Sextakkord (G/B): Bass stufenweise C – B – A statt Sprung“", () => {
    const g = toSplit(makeChord("G", "maj"));
    expect(bassSuggestionText(de, sugg("passing"), g)).toBe("G als Sextakkord (G/B): Bass stufenweise C – B – A statt Sprung");
    expect(bassSuggestionText(en, sugg("passing"), g)).toBe("G in first inversion (G/B): stepwise bass C – B – A instead of a leap");
    expect(bassLineText(de, ["Bb", "C#", "D"])).toBe("B♭ – C♯ – D");
  });

  it("alle Begründungen und Formen haben Texte (DE/EN, kein Schlüssel als Text)", () => {
    const reasons: BassReason[] = ["passing", "neighbor", "pedal", "step", "cadential", "seventhDown"];
    for (const f of [de, en]) {
      for (const r of reasons) {
        for (const [chord, inv] of [[makeChord("C", "maj"), 2], [makeChord("C", "7"), 3]] as const) {
          const text = bassSuggestionText(f, sugg(r, inv), toSplit(chord));
          expect(text).not.toContain("voicing.");
          expect(text).toContain("C – B – A");
        }
      }
    }
  });

  it("Form der Umkehrung: Dreiklang Sext-/Quartsext-, Septakkord Quintsext-/Terzquart-/Sekundakkord", () => {
    expect(inversionForm(makeChord("C", "maj"), 1)).toBe("triad1");
    expect(inversionForm(makeChord("C", "maj"), 2)).toBe("triad2");
    expect(inversionForm(makeChord("C", "maj"), 3)).toBe("triad2");
    expect([1, 2, 3].map((i) => inversionForm(makeChord("G", "7"), i))).toEqual(["seventh1", "seventh2", "seventh3"]);
    expect(bassSuggestionText(de, sugg("seventhDown", 3), toSplit(makeChord("C", "7")))).toMatch(/^C7 als Sekundakkord \(C7\/B♭\)/);
  });

  it("Regelverstöße je Art, Plural, feste Reihenfolge", () => {
    const vs = [
      { kind: "overlap" as const, index: 1 }, { kind: "parallelFifths" as const, index: 2 }, { kind: "parallelFifths" as const, index: 3 },
      { kind: "leadingTone" as const, index: 3 },
    ];
    expect(violationCounts(vs)).toEqual([
      { kind: "parallelFifths", count: 2 }, { kind: "leadingTone", count: 1 }, { kind: "overlap", count: 1 },
    ]);
    expect(violationsText(de, vs)).toBe("2 Quintparallelen, 1× Leitton nicht aufgelöst, 1 Stimmüberschneidung");
    expect(violationsText(en, vs)).toBe("2 parallel fifths, 1 unresolved leading tone, 1 voice overlap");
    expect(violationsText(de, [])).toBe("");
  });

  it("Bewegung mit einer Nachkommastelle in der Schreibweise der Sprache", () => {
    expect(movementText(de, 2.56)).toBe("2,6");
    expect(movementText(en, 2.56)).toBe("2.6");
  });
});
