import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { MAX_ITEMS } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";
import { MAX_NOTES, absoluteNotes, type AbsNote } from "./melody";

const n = (start: number, beats = 0.25, pitch = 60): AbsNote => ({ start, beats, pitch, velocity: 100 });

/** Projekt mit k Akkorden à 4 Schläge (ohne Verlaufsschritte). */
function store(k: number): ProjectStore {
  const p = new ProjectStore();
  const items = Array.from({ length: k }, (_, i) => ({ id: `i${i}`, chord: makeChord("C", "maj"), beats: 4 }));
  p.load({ ...p.toData(), items });
  return p;
}

describe("Melodie übernehmen an den Grenzen", () => {
  it("zu viele Elemente: übernimmt bis zum letzten möglichen N.C.-Platz, Ursache „items“, ein Verlaufsschritt", () => {
    const p = store(MAX_ITEMS - 2);
    const end = (MAX_ITEMS - 2) * 4;
    const rev = p.historyRevision;
    const r = p.replaceMelodyClamped(end - 4, end + 40, [n(end - 4), n(end + 1), n(end + 6), n(end + 30)]);
    expect(r).toEqual({ applied: true, notes: 3, cut: "items" });
    expect(p.items).toHaveLength(MAX_ITEMS);
    expect(absoluteNotes(p.items).map((x) => x.start)).toEqual([end - 4, end + 1, end + 6]);
    expect(p.historyRevision).toBe(rev + 1);
  });

  it("nichts übernehmbar (Folge voll, Zeitraum dahinter): kein Verlaufsschritt, Ursache „items“", () => {
    const p = store(MAX_ITEMS);
    const end = MAX_ITEMS * 4;
    const rev = p.historyRevision;
    expect(p.replaceMelodyClamped(end, end + 4, [n(end)])).toEqual({ applied: false, notes: 0, cut: "items" });
    expect(p.historyRevision).toBe(rev);
  });

  it("zu viele Noten: die letzten neuen entfallen, Ursache „notes“", () => {
    const p = store(1);
    const many = Array.from({ length: MAX_NOTES + 10 }, (_, i) => n(i * 0.25));
    const r = p.replaceMelodyClamped(0, (MAX_NOTES + 10) * 0.25, many);
    expect(r).toEqual({ applied: true, notes: MAX_NOTES, cut: "notes" });
    expect(p.melodyNoteCount).toBe(MAX_NOTES);
  });

  it("innerhalb der Grenzen wie replaceMelody", () => {
    const p = store(2);
    expect(p.replaceMelodyClamped(0, 8, [n(0, 1), n(4, 2)])).toEqual({ applied: true, notes: 2, cut: null });
    expect(absoluteNotes(p.items)).toEqual([n(0, 1), n(4, 2)]);
  });
});
