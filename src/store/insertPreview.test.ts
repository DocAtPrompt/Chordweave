import { beforeEach, describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import { ProjectStore } from "./project.svelte";
import { distributeNotes, soundingMelody } from "./melody";
import { slotSymbol } from "../theory";
import type { TimelineItem } from "./progression";

// Vorschau je Einfügeart: Element davor, eingefügte Akkorde, Element danach
const C: Key = { tonic: "C", scale: "major" };
const ch = (r: string) => makeChord(r, "maj");
let p: ProjectStore;
const syms = (items: { chord: Parameters<typeof slotSymbol>[0] }[]) => items.map((i) => slotSymbol(i.chord));
/** Gespielte Elemente der Vorschau (ab `start`; davor der stumme Vorlauf für die Taktlage). */
const played = (prev: { items: TimelineItem[]; start?: number }) => {
  let t = 0;
  return prev.items.filter((it) => {
    const keep = t >= (prev.start ?? 0) - 1e-9;
    t += it.beats;
    return keep;
  });
};

beforeEach(() => {
  p = new ProjectStore();
  p.key = C;
  p.insertMany([ch("C"), ch("F"), ch("G"), ch("A")], [4, 4, 4, 4], "append");
  p.select(null);
});

describe("Vorschau je Einfügeart", () => {
  it("ans Ende: der letzte Akkord davor, dann die neuen (davor ein stummer Vorlauf ab dem Pattern-Abschnitt)", () => {
    const prev = p.insertPreview([ch("D"), ch("E")], [4, 4], "append", C)!;
    expect(prev.start).toBe(12);
    expect(syms(prev.items)).toEqual(["N.C.", "N.C.", "N.C.", "A", "D", "E"]);
    expect(syms(played(p.insertPreview([ch("D"), ch("E")], [4, 4], "append", C)!))).toEqual(["A", "D", "E"]);
  });

  it("nach der Auswahl: Akkord davor, die neuen, Akkord danach", () => {
    p.select(p.items[1].id);
    expect(syms(played(p.insertPreview([ch("D")], [4], "afterSelection", C)!))).toEqual(["F", "D", "G"]);
    p.extendSelection(p.items[3].id);
    expect(syms(played(p.insertPreview([ch("D")], [4], "afterSelection", C)!))).toEqual(["A", "D"]);
  });

  it("N.C. füllen: die N.C.-Plätze ab der Auswahl, ein Rest bleibt N.C.", () => {
    p.insertNc(1, 8);
    p.select(p.items[1].id);
    expect(syms(played(p.insertPreview([ch("D")], [4], "afterSelection", C)!))).toEqual(["C", "D", "N.C."]);
    expect(syms(played(p.insertPreview([ch("D"), ch("E")], [4, 4], "afterSelection", C)!))).toEqual(["C", "D", "E", "F"]);
  });

  it("Timeline ersetzen: nur die neuen Akkorde, mit der vorhandenen Melodie über ihnen", () => {
    p.items = distributeNotes(p.items, [{ start: 0, beats: 2, pitch: 72, velocity: 90 }, { start: 6, beats: 4, pitch: 74, velocity: 90 }]);
    const prev = p.insertPreview([ch("D"), ch("E")], [4, 4], "replace", C)!;
    expect(syms(played(prev))).toEqual(["D", "E"]);
    expect(soundingMelody(prev.items).map((n) => [n.start, n.beats, n.pitch])).toEqual([[0, 2, 72], [6, 2, 74]]);
  });

  it("ändert die Folge nicht; unmöglich (über 512 Elemente) → null", () => {
    const before = JSON.stringify(p.items);
    p.insertPreview([ch("D")], [4], "append", C);
    expect(JSON.stringify(p.items)).toBe(before);
    const many = Array.from({ length: 510 }, () => ch("C"));
    expect(p.insertPreview(many, many.map(() => 1), "append", C)).toBeNull();
  });
});
