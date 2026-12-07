import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { finishRecording, recGrid, type RecEvent, type RecGrid } from "./recorder";
import type { Meter } from "../meter";

const ev = (beat: number, root: string): RecEvent => ({ beat, chord: makeChord(root, "maj") });
const roots = (r: { chords: { root: string }[] }) => r.chords.map((c) => c.root);
interface O {
  beatsPerBar: number;
  maxBeats: number;
  initial?: ReturnType<typeof makeChord> | null;
}
/** Gleichmäßiges Raster (Schritt in Schlägen) in Takten zu bpb Schlägen – wie das Raster in 4/4. */
const even = (step: number, bpb: number): RecGrid => ({ bar: bpb, offsets: Array.from({ length: Math.ceil(bpb / step) }, (_, i) => i * step) });
const fin = (events: RecEvent[], stop: number, grid: number, o: Partial<O> = {}) =>
  finishRecording(events, stop, even(grid, o.beatsPerBar ?? 4), { maxBeats: o.maxBeats ?? 64, initial: o.initial });

describe("finishRecording", () => {
  it("rundet auf Takte (Raster 4) und lässt den letzten Akkord bis zum Ende des Stopp-Schritts klingen", () => {
    const r = fin([ev(0.1, "C"), ev(3.9, "F"), ev(8.2, "G")], 10.5, 4);
    expect(roots(r)).toEqual(["C", "F", "G"]);
    expect(r.beats).toEqual([4, 4, 4]);
  });
  it("Raster Schlag und halber Takt", () => {
    const beat = fin([ev(0.4, "C"), ev(1.6, "D")], 2.5, 1);
    expect(roots(beat)).toEqual(["C", "D"]);
    expect(beat.beats).toEqual([2, 1]);
    const half = fin([ev(0, "C"), ev(2.9, "D"), ev(5.2, "E")], 7.1, 2);
    expect(half.beats).toEqual([2, 4, 2]);
  });
  it("bei gleichem Rasterpunkt gewinnt das spätere Ereignis", () => {
    const r = fin([ev(0, "C"), ev(1.9, "A"), ev(2.2, "B")], 4, 2);
    expect(roots(r)).toEqual(["C", "B"]);
    expect(r.beats).toEqual([2, 2]);
  });
  it("Akkorde aus dem Vorzähler zählen auf Beat 0, der spätere gewinnt", () => {
    const r = fin([ev(-3, "C"), ev(-0.4, "D"), ev(4.1, "E")], 8, 4);
    expect(roots(r)).toEqual(["D", "E"]);
    expect(r.beats).toEqual([4, 4]);
  });
  it("Stopp mitten im Schritt rundet auf, mindestens ein Schritt", () => {
    expect(fin([ev(0, "C")], 2.3, 1).beats).toEqual([3]);
    expect(fin([ev(0, "C")], 3, 1).beats).toEqual([3]);
    expect(fin([ev(7.9, "C")], 7.95, 4).beats).toEqual([4]);
    expect(fin([ev(-1, "C")], -0.5, 4).beats).toEqual([4]);
  });
  it("Stopp knapp nach der Rastergrenze (bis ⅛ Schlag) verlängert nicht um einen Schritt", () => {
    expect(fin([ev(0, "C")], 1.1, 1).beats).toEqual([1]);
    expect(fin([ev(0, "C")], 1.125, 1).beats).toEqual([1]);
    expect(fin([ev(0, "C")], 1.2, 1).beats).toEqual([2]);
    expect(fin([ev(0, "C"), ev(4, "F")], 8.01, 2).beats).toEqual([4, 4]);
  });
  it("der letzte Akkord reicht höchstens einen Takt über sein Ereignis hinaus", () => {
    expect(fin([ev(0, "C")], 5.3, 4).beats).toEqual([4]);
    expect(fin([ev(0, "C")], 500, 1).beats).toEqual([4]);
    expect(fin([ev(0, "C"), ev(2, "F")], 300, 2).beats).toEqual([2, 4]);
    expect(fin([ev(0, "C")], 300, 1, { beatsPerBar: 3 }).beats).toEqual([3]);
  });
  it("jede Länge höchstens maxBeats (Grenze der Projektdatei)", () => {
    const r = fin([ev(0, "C"), ev(100, "F")], 101, 1);
    expect(r.beats).toEqual([64, 1]);
    expect(fin([ev(0, "C"), ev(10, "F")], 11, 1, { maxBeats: 8 }).beats).toEqual([8, 1]);
  });
  it("beim Start gehaltener Akkord gilt ab Beat 0; spätere Ereignisse auf Beat 0 gewinnen", () => {
    const held = makeChord("A", "m");
    const r = fin([ev(4, "F")], 8, 4, { initial: held });
    expect(r.chords.map((c) => c.root)).toEqual(["A", "F"]);
    expect(r.beats).toEqual([4, 4]);
    expect(roots(fin([ev(-1, "D")], 4, 4, { initial: held }))).toEqual(["D"]);
    expect(roots(fin([], 4, 4, { initial: held }))).toEqual(["A"]);
  });
  it("sortiert Ereignisse nach Zeit und kopiert die Akkorde", () => {
    const a = ev(4, "F");
    const r = fin([a, ev(0, "C")], 8, 4);
    expect(roots(r)).toEqual(["C", "F"]);
    expect(r.chords[1]).toEqual(a.chord);
    expect(r.chords[1]).not.toBe(a.chord);
  });
  it("beginnt beim ersten Ereignis (Stille davor entfällt)", () => {
    const r = fin([ev(4.2, "C"), ev(8, "G")], 12, 4);
    expect(roots(r)).toEqual(["C", "G"]);
    expect(r.beats).toEqual([4, 4]);
  });
  it("leere Aufnahme", () => {
    expect(fin([], 8, 4)).toEqual({ chords: [], beats: [], played: [] });
  });
});

describe("Aufnahme-Raster je Taktart", () => {
  const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
  it("Achtel, Zählzeit, ½ Takt (nach Zählzeiten, erste Hälfte aufgerundet) und Takt", () => {
    expect(recGrid("eighth", m(3, 4))).toEqual({ bar: 3, offsets: [0, 0.5, 1, 1.5, 2, 2.5] });
    expect(recGrid("beat", m(4, 4))).toEqual({ bar: 4, offsets: [0, 1, 2, 3] });
    expect(recGrid("beat", m(6, 8))).toEqual({ bar: 3, offsets: [0, 1.5] });
    expect(recGrid("beat", m(7, 8))).toEqual({ bar: 3.5, offsets: [0, 1, 2] });
    expect(recGrid("half", m(4, 4))).toEqual({ bar: 4, offsets: [0, 2] });
    expect(recGrid("half", m(3, 4))).toEqual({ bar: 3, offsets: [0, 2] });
    expect(recGrid("half", m(7, 8))).toEqual({ bar: 3.5, offsets: [0, 2] });
    expect(recGrid("half", m(5, 8, [2, 3]))).toEqual({ bar: 2.5, offsets: [0, 1] });
    expect(recGrid("bar", m(12, 8))).toEqual({ bar: 6, offsets: [0] });
  });
  it("Längen im ungleichmäßigen Raster (7/8 2+2+3, Zählzeiten 0 1 2 | 3½ …)", () => {
    const grid = recGrid("beat", m(7, 8));
    const r = finishRecording([ev(0.1, "C"), ev(1.9, "F"), ev(3.4, "G"), ev(4.6, "A")], 6.2, grid, { maxBeats: 64 });
    expect(roots(r)).toEqual(["C", "F", "G", "A"]);
    // Rasterpunkte 0, 2, 3,5, 4,5; Stopp 6,2 → nächster Punkt 7
    expect(r.beats).toEqual([2, 1.5, 1, 2.5]);
  });
  it("der letzte Akkord reicht höchstens einen Takt der Taktart, mindestens bis zum nächsten Rasterpunkt", () => {
    expect(finishRecording([ev(0, "C")], 100, recGrid("beat", m(6, 8)), { maxBeats: 64 }).beats).toEqual([3]);
    expect(finishRecording([ev(1.5, "C")], 1.55, recGrid("beat", m(6, 8)), { maxBeats: 64 }).beats).toEqual([1.5]);
    expect(finishRecording([ev(2, "C")], 2.1, recGrid("beat", m(7, 8)), { maxBeats: 64 }).beats).toEqual([1.5]);
    expect(finishRecording([ev(0, "C")], 0.8, recGrid("eighth", m(4, 4)), { maxBeats: 64 }).beats).toEqual([1]);
  });
  it("½ Takt in 3/4: Punkte 0 und 2 je Takt", () => {
    const r = finishRecording([ev(0, "C"), ev(1.8, "F"), ev(3.2, "G")], 5.5, recGrid("half", m(3, 4)), { maxBeats: 64 });
    expect(r.beats).toEqual([2, 1, 3]);
  });
});

describe("gespielte Töne je aufgenommenem Akkord (Stimmführung)", () => {
  it("laufen mit den Akkorden durch; bei gleichem Rasterpunkt gewinnt das spätere Ereignis samt Tönen", () => {
    const grid: RecGrid = { bar: 4, offsets: [0, 1, 2, 3] };
    const events: RecEvent[] = [
      { beat: 0, chord: makeChord("C", "maj"), notes: [36, 64, 67, 72] },
      { beat: 1.9, chord: makeChord("F", "maj"), notes: [41, 65, 69, 72] },
      { beat: 2.1, chord: makeChord("G", "maj"), notes: [43, 62, 67, 71] },
    ];
    const r = finishRecording(events, 4, grid, { maxBeats: 64, initial: makeChord("A", "m"), initialNotes: [45, 60, 64, 69] });
    expect(r.chords.map((c) => c.root)).toEqual(["C", "G"]);
    expect(r.played).toEqual([[36, 64, 67, 72], [43, 62, 67, 71]]);
  });
});
