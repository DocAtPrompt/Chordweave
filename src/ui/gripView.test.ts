import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { INSTRUMENTS, chooseGrip, gripNotes } from "../fretboard";
import { displayChord, gripChord, makeChord, shownSymbol, type Chord } from "../theory";
import { playedToSplit } from "../store/leading";

// Griffbild mit getrenntem Bass: in der neuen Darstellung ist die Umkehrung der Bass – der Griff hat ihn als tiefsten
// Ton, das Symbol trägt den Slash wie überall sonst (`shownSymbol`).
vi.mock("./uiPreview", () => ({ previewGripNotes: async () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const guitar = INSTRUMENTS.guitar;
const lowestPc = (c: Chord) => {
  const g = chooseGrip(c, guitar, null).grip;
  return g ? gripNotes(g, guitar)[0] % 12 : null;
};

describe("Griffbild in der neuen Darstellung", () => {
  it("G/B als Umkehrung: derselbe Griff wie G/B als Slash-Bass (B im Bass), Symbol mit Slash", () => {
    const inv: Chord = { ...makeChord("G", "maj", { inversion: 1 }), split: true };
    const slash: Chord = { ...makeChord("G", "maj", { bass: "B" }), split: true };
    expect(gripChord(inv).bass).toBe("B");
    expect(lowestPc(gripChord(inv))).toBe(11);
    expect(lowestPc(gripChord(inv))).toBe(lowestPc(gripChord(slash)));
    expect(shownSymbol(inv)).toBe("G/B");
  });
  it("eingespielt E4 G4 C5 (C/E): Griff mit E im Bass", () => {
    const detected = makeChord("C", "maj", { bass: "E" });
    const taken = playedToSplit(detected, [64, 67, 72], "jazzPop");
    expect(taken.inversion).toBe(1);
    expect(lowestPc(gripChord(taken))).toBe(4);
    expect(lowestPc(gripChord(taken))).toBe(lowestPc(displayChord(detected)));
  });
  it("Grundstellung und alte Darstellung unverändert (Umkehrung dort nur die Lage)", () => {
    const root: Chord = { ...makeChord("G", "maj"), split: true };
    expect(gripChord(root)).toEqual(root);
    const legacy = makeChord("G", "maj", { inversion: 1 });
    expect(gripChord(legacy)).toEqual(legacy);
    const custom: Chord = { ...makeChord("C", "maj"), split: true, inversion: 1, customNotes: [52, 60, 67] };
    expect(gripChord(custom)).toEqual(displayChord(custom));
  });
  it("Inspektor: das Griffbild zeigt das Symbol mit Slash", async () => {
    const { default: GripView } = await import("./GripView.svelte");
    const inv: Chord = { ...makeChord("G", "maj", { inversion: 1 }), split: true };
    const { body } = render(GripView, { props: { chord: inv, instrument: "guitar" } });
    expect(body).toContain("G/B");
  });
});
