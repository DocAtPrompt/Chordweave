import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import type { TimelineItem } from "../store/progression";
import { keyAtBeat, keyChangesInRange } from "./keys";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const Eb: Key = { tonic: "Eb", scale: "major" };
const seq = (beats: number[], keys: Record<number, Key> = {}): TimelineItem[] =>
  beats.map((b, i) => ({ id: `i${i}`, chord: makeChord("C", "maj"), beats: b, ...(keys[i] ? { key: keys[i] } : {}) }));

describe("keyAtBeat", () => {
  it("Tonart des Akkords, der am Schlag klingt", () => {
    const items = seq([4, 2, 2, 4], { 1: G, 3: Eb });
    expect([0, 3.5, 4, 5.9, 6, 8, 11].map((b) => keyAtBeat(items, C, b).tonic)).toEqual(["C", "C", "G", "G", "G", "Eb", "Eb"]);
  });
  it("nach dem Ende: Tonart des letzten Akkords; ohne Akkorde die Anfangstonart", () => {
    expect(keyAtBeat(seq([4], { 0: G }), C, 10)).toEqual(G);
    expect(keyAtBeat([], C, 0)).toEqual(C);
  });
});

describe("keyChangesInRange", () => {
  const items = seq([4, 4, 4, 4], { 1: G, 2: Eb, 3: C });

  it("ganze Folge: Anfangstonart bei 0, dann je Wechselakkord", () => {
    expect(keyChangesInRange(items, C, 0, 16)).toEqual([
      { time: 0, key: C }, { time: 4, key: G }, { time: 8, key: Eb }, { time: 12, key: C },
    ]);
  });

  it("Bereich: Tonart am Bereichsanfang, Zeiten relativ dazu, nur Wechsel im Bereich", () => {
    expect(keyChangesInRange(items, C, 6, 12)).toEqual([{ time: 0, key: G }, { time: 2, key: Eb }]);
    expect(keyChangesInRange(items, C, 8, 10)).toEqual([{ time: 0, key: Eb }]);
  });

  it("Wechsel auf dieselbe Tonart entfällt", () => {
    expect(keyChangesInRange(seq([4, 4], { 1: { tonic: "C", scale: "major" } }), C, 0, 8)).toEqual([{ time: 0, key: C }]);
  });
});
