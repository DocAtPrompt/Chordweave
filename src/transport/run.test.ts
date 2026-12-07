import { describe, expect, it } from "vitest";
import type { NoteEvent } from "./events";
import { planRun, runPosition, startOffset } from "./run";

const ev: NoteEvent[] = [
  { midi: 60, time: 0, duration: 3.98, velocity: 0.8 },
  { midi: 64, time: 4, duration: 3.98, velocity: 0.8 },
];

describe("startOffset", () => {
  it("faltet den Versatz mit Loop auf den Bereich", () => {
    expect(startOffset(10, { start: 0, end: 8, loop: true })).toBe(2);
    expect(startOffset(8, { start: 0, end: 8, loop: true })).toBe(0);
  });
  it("mit Loop: negativer Versatz = Vorlauf vor dem Loop-Start (Clock), höchstens bis zum Timeline-Anfang", () => {
    expect(startOffset(-2, { start: 4, end: 8, loop: true })).toBe(-2);
    expect(startOffset(-6, { start: 4, end: 8, loop: true })).toBe(-4);
    expect(startOffset(-1e-12, { start: 0, end: 8, loop: true })).toBe(0);
  });
  it("ohne Loop: hinter dem Ende nichts, negative Werte ab 0", () => {
    expect(startOffset(8, { start: 0, end: 8, loop: false })).toBeNull();
    expect(startOffset(-1, { start: 0, end: 8, loop: false })).toBe(0);
    expect(startOffset(3, { start: 0, end: 8, loop: false })).toBe(3);
  });
  it("leerer Bereich → nichts", () => {
    expect(startOffset(0, { start: 4, end: 4, loop: true })).toBeNull();
  });
});

describe("planRun", () => {
  it("ohne Versatz mit Loop: nur die Schleife ab 0", () => {
    const p = planRun(ev, { start: 0, end: 8, loop: true }, 0, 60);
    expect(p.first).toEqual([]);
    expect(p.loopAt).toBe(0);
    expect(p.loop!.filter((n) => n.type === "on").map((n) => n.time)).toEqual([0, 4]);
  });
  it("mit Versatz: Rest des Bereichs zuerst (laufender Akkord setzt sofort ein), dann die Schleife", () => {
    const p = planRun(ev, { start: 0, end: 8, loop: true }, 2, 60);
    expect(p.first.map((n) => [n.type, n.midi, +n.time.toFixed(2)])).toEqual([
      ["on", 60, 0],
      ["off", 60, 1.98],
      ["on", 64, 2],
      ["off", 64, 5.98],
    ]);
    expect(p.loopAt).toBe(6);
    expect(p.loop!.length).toBe(4);
  });
  it("mit Vorlauf: ab der Position vor dem Loop bis zum Loop-Ende, dann die Schleife", () => {
    const p = planRun(ev, { start: 4, end: 8, loop: true }, -4, 60);
    expect(p.first.filter((n) => n.type === "on").map((n) => [n.midi, n.time])).toEqual([[60, 0], [64, 4]]);
    expect(p.loopAt).toBe(8);
    expect(p.loop!.filter((n) => n.type === "on").map((n) => [n.midi, n.time])).toEqual([[64, 0]]);
  });
  it("ohne Loop: nur der Rest, keine Schleife", () => {
    const p = planRun(ev, { start: 0, end: 8, loop: false }, 5, 120);
    expect(p.loop).toBeNull();
    expect(p.remaining).toBe(3);
    expect(p.first.filter((n) => n.type === "on").map((n) => [n.midi, n.time])).toEqual([[64, 0]]);
  });
});

describe("runPosition", () => {
  it("zählt ab dem Versatz und wiederholt mit Loop", () => {
    expect(runPosition(1, { start: 4, end: 12, loop: true }, 6)).toBe(11);
    expect(runPosition(3, { start: 4, end: 12, loop: true }, 6)).toBe(5);
  });
  it("läuft mit Vorlauf linear bis zum Loop-Start, dann im Loop", () => {
    expect(runPosition(1, { start: 4, end: 12, loop: true }, -4)).toBe(1);
    expect(runPosition(4, { start: 4, end: 12, loop: true }, -4)).toBe(4);
    expect(runPosition(13, { start: 4, end: 12, loop: true }, -4)).toBe(5);
  });
  it("bleibt ohne Loop am Ende stehen", () => {
    expect(runPosition(10, { start: 0, end: 8, loop: false }, 2)).toBe(8);
    expect(runPosition(-1, { start: 0, end: 8, loop: false }, 2)).toBe(2);
  });
});
