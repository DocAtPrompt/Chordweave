import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import { makeChord } from "../theory";
import { meterAtBeat, timeSigsInRange } from "./meters";

const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
const M44 = m(4, 4);
const seq = (beats: number[], meters: Record<number, Meter> = {}): TimelineItem[] =>
  beats.map((b, i) => ({ id: `i${i}`, chord: makeChord("C", "maj"), beats: b, ...(meters[i] ? { meter: meters[i] } : {}) }));
const view = (r: ReturnType<typeof timeSigsInRange>) => r.map((x) => [x.time, `${x.sig.num}/${x.sig.den}`]);

describe("meterAtBeat", () => {
  it("Taktart des Akkords, der am Schlag klingt; danach die letzte; ohne Akkorde die Anfangstaktart", () => {
    const items = seq([4, 3.5, 3], { 1: m(7, 8), 2: m(3, 4) });
    expect([0, 3.5, 4, 7, 7.5, 20].map((b) => meterAtBeat(items, M44, b).num)).toEqual([4, 4, 7, 7, 3, 3]);
    expect(meterAtBeat([], m(6, 8), 0)).toEqual(m(6, 8));
  });
});

describe("timeSigsInRange", () => {
  it("Anfang, Wechsel und verkürzte Takte (Nenner 8 für Achtel-Takte), Zeiten relativ zum Bereich", () => {
    const items = seq([4, 2, 3.5, 3.5, 2.5, 3], { 2: m(7, 8), 5: m(6, 8) });
    // 4/4 | 2/4 verkürzt | 7/8 | 7/8 | 5/8 verkürzt | 6/8
    expect(view(timeSigsInRange(items, M44, 0, 18.5))).toEqual([[0, "4/4"], [4, "2/4"], [6, "7/8"], [13, "5/8"], [15.5, "6/8"]]);
  });

  it("ohne Wechsel nur die Anfangstaktart", () => {
    expect(view(timeSigsInRange(seq([3, 3, 3]), m(3, 4), 0, 9))).toEqual([[0, "3/4"]]);
    expect(view(timeSigsInRange([], m(12, 8), 0, 0))).toEqual([[0, "12/8"]]);
  });

  it("Bereich: Takte ab dem Bereichsanfang (Taktart dort), Wechsel am Bereichsende entfallen", () => {
    const items = seq([4, 4, 3, 3], { 2: m(3, 4) });
    expect(view(timeSigsInRange(items, M44, 4, 10))).toEqual([[0, "4/4"], [4, "3/4"]]);
    expect(view(timeSigsInRange(items, M44, 8, 14))).toEqual([[0, "3/4"]]);
    expect(view(timeSigsInRange(items, M44, 0, 8))).toEqual([[0, "4/4"]]);
  });

  it("Gruppierung bleibt erhalten (7/8 3+2+2)", () => {
    const r = timeSigsInRange(seq([3.5], { 0: m(7, 8, [3, 2, 2]) }), M44, 0, 3.5);
    expect(r).toEqual([{ time: 0, sig: m(7, 8, [3, 2, 2]) }]);
  });
});
