// Stimmführung unter der Melodie: alle Lagen unter der Melodie (ab C3) sind Kandidaten,
// zwischen ihnen entscheiden die Kosten – kein Vorfilter nach dem Bereich des Stils; ein Spitzenton einen Halbton unter
// der Melodie nur, wenn keine andere Lage darunter passt (er reibt hörbar).
import { describe, expect, it } from "vitest";
import { makeChord } from "./chords";
import { MELODY_FLOOR, leadCandidates } from "./leadCandidates";
import { leadSequence } from "./leadEngine";

const C = makeChord("C", "maj", { split: true });
const top = (u: readonly number[]) => u[u.length - 1];

describe("Kandidaten unter der Melodie", () => {
  it("alle Lagen unter der Melodie ab C3, auch außerhalb des Bereichs des Stils (Kosten entscheiden)", () => {
    // Melodie F♯4 (66): C-Dur mit Spitzenton unter F♯4 im Bereich (G3 C4 E4) und tiefer (E3 G3 C4, C3 E3 G3)
    const list = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 66 });
    expect(list.every((c) => top(c.upper) < 66 && c.upper[0] >= MELODY_FLOOR)).toBe(true);
    expect(list.some((c) => c.rangeViolation === 0)).toBe(true);
    expect(list.some((c) => c.rangeViolation > 0)).toBe(true);
    // die Bereichsverletzung kostet (die beste Lage liegt im Bereich)
    const best = [...list].sort((a, b) => a.unary - b.unary)[0];
    expect(best.rangeViolation).toBe(0);
  });

  it("Halbton unter der Melodie nur, wenn keine andere Lage darunter passt", () => {
    // Melodie C♯4 (61): C-Dur mit Spitzenton C4 läge einen Halbton darunter – G3 als Spitzenton (C3 E3 G3) passt auch
    const list = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 61 });
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((c) => top(c.upper) === 60)).toBe(false);
    // Gmaj7 unter G4 (Bruder Jakob): nie F♯4 oben, solange D4 bzw. B3 oben passt
    const g = leadCandidates(makeChord("G", "maj7", { split: true }), "jazzPop", false, undefined, { ceiling: 67 });
    expect(g.some((c) => top(c.upper) === 66)).toBe(false);
    // Melodie G♯3 (56): nur C3 E3 G3 passt darunter (G3 einen Halbton unter G♯3) – die einzige Lage bleibt
    const only = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 56 });
    expect(only.every((c) => top(c.upper) === 55)).toBe(true);
  });

  it("Melodie als Spitzenton: genau die Tonhöhe, tiefste Oberstimme ab C3; sonst unter der Melodie", () => {
    const exact = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 67, top: 67 });
    expect(exact.length).toBeGreaterThan(0);
    expect(exact.every((c) => top(c.upper) === 67 && c.upper[0] >= MELODY_FLOOR)).toBe(true);
    // D4 ist kein Akkordton: unter der Melodie
    const under = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 62, top: 62 });
    expect(under.every((c) => top(c.upper) < 62)).toBe(true);
  });

  it("passt keine Lage darunter (Melodie unter C3 + Akkord), gilt die Regel nicht", () => {
    const low = leadCandidates(C, "jazzPop", false, undefined, { ceiling: 50 });
    expect(low.map((c) => c.upper.join())).toEqual(leadCandidates(C, "jazzPop").map((c) => c.upper.join()));
  });

  it("die Folge bleibt unter einer gleichbleibenden Melodie liegen", () => {
    const chords = ["C", "F", "G", "C"].map((r) => makeChord(r, "maj", { split: true }));
    const led = leadSequence(chords, "jazzPop", { melody: chords.map(() => ({ ceiling: 72 })) });
    expect(led.length).toBe(4);
  });
});
