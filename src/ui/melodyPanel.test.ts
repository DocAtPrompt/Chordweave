import { describe, expect, it } from "vitest";
import { keyHintScopeId, keyHintScopeOf, melodyPanelView, variantText } from "./melodyPanel";
import { barMap, type TimelineItem } from "../store/progression";
import { makeChord, type Chord, type Quality } from "../theory";
import type { Meter } from "../meter";

describe("Reiter „Melodie“: Ansicht", () => {
  const base = { legacy: false, hasMelody: true, hasRange: true, selectionCount: 0 };
  it("Bereich oder nichts gewählt → Ansicht A, ein Element → Ansicht B", () => {
    expect(melodyPanelView(base)).toBe("range");
    expect(melodyPanelView({ ...base, selectionCount: 3 })).toBe("range");
    expect(melodyPanelView({ ...base, selectionCount: 1 })).toBe("single");
  });
  it("Hinweise: altes Projekt vor allem, dann ohne Melodie", () => {
    expect(melodyPanelView({ ...base, legacy: true, hasMelody: false })).toBe("legacy");
    expect(melodyPanelView({ ...base, hasMelody: false, selectionCount: 1 })).toBe("noMelody");
    expect(melodyPanelView({ ...base, hasRange: false })).toBe("noMelody");
  });
});

describe("Tonart-Hinweis: „gilt für“", () => {
  const part = { from: 2, to: 3, partial: true };
  const whole = { from: 0, to: 5, partial: false };
  it("Vorgabe: Teilbereich → nur der Bereich, sonst der Abschnitt", () => {
    expect(keyHintScopeOf(part, null)).toBe("range");
    expect(keyHintScopeOf(whole, null)).toBe("section");
  });
  it("die Wahl gilt für denselben Hinweis-Bereich, ein anderer beginnt mit der Vorgabe", () => {
    const chosen = { id: keyHintScopeId(part), scope: "section" as const };
    expect(keyHintScopeOf(part, chosen)).toBe("section");
    expect(keyHintScopeOf({ ...part, to: 4 }, chosen)).toBe("range");
  });
});

describe("Varianten-Text", () => {
  const FOUR: Meter = { num: 4, den: 4 };
  const THREE: Meter = { num: 3, den: 4 };
  const ch = (root: string, quality: Quality, extra: Partial<Chord> = {}) => makeChord(root, quality, { split: true, ...extra });
  const item = (id: string, chord: Chord | null, beats: number, extra: Partial<TimelineItem> = {}): TimelineItem => ({ id, chord, beats, ...extra });

  it("zeigt festgenagelte Akkorde an ihrer Stelle, Taktstriche nach der Takt-Abbildung", () => {
    const items = [
      item("a", ch("D", "maj"), 4),
      item("b", ch("A", "7", { inversion: 1, pinned: true }), 4),
      item("c", ch("D", "maj"), 2),
      item("d", ch("G", "maj"), 2),
      item("e", ch("A", "maj"), 3, { meter: THREE }),
      item("f", null, 3),
    ];
    expect(variantText(items, 0, 5, barMap(items, FOUR))).toBe("D | A7/C♯ | D G | A | N.C.");
  });

  it("nur der Bereich, Taktstriche auch zwischen Elementen in der Mitte", () => {
    const items = [item("a", ch("C", "maj"), 4), item("b", ch("F", "maj"), 4), item("c", ch("G", "7", { pinned: true }), 2), item("d", ch("C", "maj"), 2)];
    expect(variantText(items, 1, 3, barMap(items, FOUR))).toBe("F | G7 C");
  });
});
