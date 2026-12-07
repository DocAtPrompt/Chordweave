import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import { makeChord } from "../theory";
import { absoluteNotes, type AbsNote } from "./melody";
import { clampMelodyTake } from "./melodyLimits";
import { replaceMelodyRange, type TimelineItem } from "./progression";

const M44: Meter = { num: 4, den: 4 };
const item = (id: string, beats: number, melody?: { at: number; beats: number; pitch: number; velocity: number }[]): TimelineItem =>
  ({ id, chord: makeChord("C", "maj"), beats, ...(melody ? { melody } : {}) });
const note = (start: number, beats = 0.25, pitch = 60): AbsNote => ({ start, beats, pitch, velocity: 90 });

describe("Grenzen der Melodie-Aufnahme: so viel wie möglich übernehmen", () => {
  it("innerhalb der Grenzen: unverändert, ohne Kürzung", () => {
    const items = [item("a", 4)];
    const r = clampMelodyTake(items, M44, 0, 8, [note(0), note(5)], 512, 4096);
    expect(r).toEqual({ end: 8, notes: [note(0), note(5)], cut: null });
  });

  it("zu viele Elemente durch N.C.-Plätze: Zeitraum endet am letzten möglichen Element", () => {
    // 3 Akkorde à 4, Grenze 5 Elemente → N.C.-Plätze nur bis Beat 20 (zwei Takte)
    const items = [item("a", 4), item("b", 4), item("c", 4)];
    const r = clampMelodyTake(items, M44, 8, 40, [note(9), note(19), note(21)], 5, 4096);
    expect(r.cut).toBe("items");
    expect(r.end).toBe(20);
    expect(r.notes).toEqual([note(9), note(19)]);
    const next = replaceMelodyRange(items, M44, 8, r.end, r.notes);
    expect(next).toHaveLength(5);
  });

  it("Folge schon an der Grenze: nur innerhalb der Folge, dahinter nichts", () => {
    const items = [item("a", 4), item("b", 4)];
    const r = clampMelodyTake(items, M44, 6, 12, [note(6), note(9)], 2, 4096);
    expect(r).toEqual({ end: 8, notes: [note(6)], cut: "items" });
    expect(clampMelodyTake(items, M44, 8, 12, [note(9)], 2, 4096)).toEqual({ end: 8, notes: [], cut: "items" });
  });

  it("zu viele Noten: die letzten neuen Noten entfallen, der Zeitraum bleibt (er wird wie aufgenommen ersetzt)", () => {
    // vorhanden: Noten bei 0, 1 (vor dem Zeitraum) und 7 (dahinter, bleibt) – Grenze 6 Noten
    const items = [item("a", 4, [{ at: 0, beats: 1, pitch: 60, velocity: 90 }, { at: 1, beats: 1, pitch: 62, velocity: 90 }]), item("b", 4, [{ at: 3, beats: 1, pitch: 64, velocity: 90 }])];
    const fresh = [note(2), note(3), note(4), note(5), note(6), note(6.5)];
    const r = clampMelodyTake(items, M44, 2, 7, fresh, 512, 6);
    // 2 davor + 1 dahinter + 3 neue = 6
    expect(r).toEqual({ end: 7, notes: [note(2), note(3), note(4)], cut: "notes" });
    const next = replaceMelodyRange(items, M44, 2, r.end, r.notes);
    expect(next && absoluteNotes(next)).toHaveLength(6);
  });

  it("vorhandene Noten im Zeitraum zählen nicht (sie werden ersetzt)", () => {
    const items = [item("a", 8, [{ at: 4, beats: 1, pitch: 60, velocity: 90 }, { at: 5, beats: 1, pitch: 60, velocity: 90 }])];
    const r = clampMelodyTake(items, M44, 0, 8, [note(0), note(1), note(2), note(3)], 512, 3);
    expect(r).toEqual({ end: 8, notes: [note(0), note(1), note(2)], cut: "notes" });
  });

  it("gar nichts übernehmbar: keine neuen Noten, Ursache genannt (der Aufrufer übernimmt dann nichts)", () => {
    const items = [item("a", 4, [{ at: 0, beats: 1, pitch: 60, velocity: 90 }])];
    const r = clampMelodyTake(items, M44, 2, 4, [note(2)], 512, 1);
    expect(r).toEqual({ end: 4, notes: [], cut: "notes" });
  });
});
