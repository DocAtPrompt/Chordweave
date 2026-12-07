import { describe, expect, it } from "vitest";
import type { NoteEvent } from "./events";
import { planDuration, planNotes } from "./schedule";

const ev: NoteEvent[] = [
  { midi: 60, time: 0, duration: 1.98, velocity: 0.8 },
  { midi: 64, time: 2, duration: 1.98, velocity: 0.7 },
];

describe("planNotes", () => {
  it("rechnet in Sekunden um und trennt On/Off", () => {
    const plan = planNotes(ev, { start: 0, end: 4, bpm: 120 });
    expect(plan.map((p) => [p.type, p.midi, +p.time.toFixed(3)])).toEqual([
      ["on", 60, 0],
      ["off", 60, 0.99],
      ["on", 64, 1],
      ["off", 64, 1.99],
    ]);
  });
  it("wiederholt den Bereich", () => {
    const plan = planNotes(ev, { start: 0, end: 4, bpm: 120, repeats: 2 });
    expect(plan.filter((p) => p.type === "on").map((p) => p.time)).toEqual([0, 1, 2, 3]);
  });
  it("schneidet auf den Bereich zu", () => {
    const plan = planNotes(ev, { start: 2, end: 4, bpm: 60 });
    expect(plan.map((p) => [p.type, p.midi, +p.time.toFixed(2)])).toEqual([["on", 64, 0], ["off", 64, 1.98]]);
  });
  it("liefert nichts für leere Bereiche", () => {
    expect(planNotes(ev, { start: 4, end: 4, bpm: 120 })).toEqual([]);
  });
});

describe("planDuration", () => {
  it("berücksichtigt Wiederholungen", () => {
    expect(planDuration({ start: 0, end: 8, bpm: 120, repeats: 3 })).toBe(12);
  });
});
