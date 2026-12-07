import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { barMap, insertItem, type TimelineItem } from "../store/progression";
import type { Meter } from "../meter";
import { barPosition, dottedTempo, lastPulseLength, meterAtPosition } from "./barPosition";

function seq(defs: [number, Meter?][], start: Meter = { num: 4, den: 4 }) {
  let items: TimelineItem[] = [];
  for (const [beats, meter] of defs) {
    items = insertItem(items, items.length, makeChord("C", "maj"), beats);
    if (meter) items[items.length - 1] = { ...items[items.length - 1], meter };
  }
  return barMap(items, start);
}

const M44: Meter = { num: 4, den: 4 };
const bars44 = seq([[8]]);

describe("barPosition: „Takt x · y“ über die Takt-Abbildung", () => {
  it("4/4: Takt und Schlag ab 1", () => {
    expect(barPosition(bars44, 0)).toEqual({ bar: 1, beat: 1 });
    expect(barPosition(bars44, 3.99)).toEqual({ bar: 1, beat: 4 });
    expect(barPosition(bars44, 4)).toEqual({ bar: 2, beat: 1 });
    expect(barPosition(bars44, 4 - 1e-12)).toEqual({ bar: 2, beat: 1 });
    expect(barPosition(bars44, 5.5)).toEqual({ bar: 2, beat: 2 });
  });
  it("y = Zählzeit der Taktart: 6/8 zwei, 7/8 nach Gruppierung", () => {
    const b68 = seq([[6]], { num: 6, den: 8 });
    expect([0, 1, 1.5, 2.9, 3, 4.6].map((p) => barPosition(b68, p))).toEqual([
      { bar: 1, beat: 1 }, { bar: 1, beat: 1 }, { bar: 1, beat: 2 }, { bar: 1, beat: 2 }, { bar: 2, beat: 1 }, { bar: 2, beat: 2 },
    ]);
    const b78 = seq([[7]], { num: 7, den: 8, groups: [3, 2, 2] });
    expect([0, 1.5, 2.5, 3.4, 3.5].map((p) => barPosition(b78, p).beat)).toEqual([1, 2, 3, 3, 1]);
  });
  it("Wechsel und verkürzte Takte: Takte zählen fortlaufend", () => {
    const bars = seq([[2], [6, { num: 3, den: 4 }]]);
    expect([0, 1, 2, 4.5, 5, 7.9].map((p) => barPosition(bars, p))).toEqual([
      { bar: 1, beat: 1 }, { bar: 1, beat: 2 }, { bar: 2, beat: 1 }, { bar: 2, beat: 3 }, { bar: 3, beat: 1 }, { bar: 3, beat: 3 },
    ]);
  });
  it("hinter dem letzten Takt in dessen Taktart weiter; negative bzw. ungültige Positionen und ohne Takte: Anfang", () => {
    const bars = seq([[3]], { num: 3, den: 4 });
    expect(barPosition(bars, 7)).toEqual({ bar: 3, beat: 2 });
    expect(barPosition(bars, -2)).toEqual({ bar: 1, beat: 1 });
    expect(barPosition(bars, Number.NaN)).toEqual({ bar: 1, beat: 1 });
    expect(barPosition([], 5)).toEqual({ bar: 1, beat: 1 });
  });
  it("Taktart an der Position", () => {
    const bars = seq([[2], [6, { num: 6, den: 8 }]]);
    expect(meterAtPosition(bars, 1, M44)).toEqual(M44);
    expect(meterAtPosition(bars, 2, M44)).toEqual({ num: 6, den: 8 });
    expect(meterAtPosition(bars, 100, M44)).toEqual({ num: 6, den: 8 });
    expect(meterAtPosition([], 0, M44)).toBe(M44);
  });
});

describe("dottedTempo: ♩. = BPM × 2/3 in 6/8, 9/8, 12/8", () => {
  it("nur bei Achtel-Taktarten mit punktierten Vierteln", () => {
    expect(dottedTempo({ num: 6, den: 8 }, 120)).toBe(80);
    expect(dottedTempo({ num: 12, den: 8 }, 96)).toBe(64);
    expect(dottedTempo({ num: 9, den: 8 }, 100)).toBeCloseTo(66.667, 3);
    expect(dottedTempo({ num: 7, den: 8 }, 120)).toBeNull();
    expect(dottedTempo({ num: 5, den: 8 }, 120)).toBeNull();
    expect(dottedTempo({ num: 3, den: 4 }, 120)).toBeNull();
  });
});

describe("lastPulseLength: letzte Zählzeit vor einem Ende (Annäherungsakkord)", () => {
  it("x/4 ein Schlag, 6/8 eine punktierte Viertel, 7/8 nach Gruppierung", () => {
    expect(lastPulseLength(bars44, 4)).toBe(1);
    expect(lastPulseLength(bars44, 6)).toBe(1);
    expect(lastPulseLength(seq([[6]], { num: 6, den: 8 }), 3)).toBe(1.5);
    expect(lastPulseLength(seq([[7]], { num: 7, den: 8 }), 3.5)).toBe(1.5);
    expect(lastPulseLength(seq([[7]], { num: 7, den: 8 }), 2)).toBe(1);
    // Ende mitten in einer Zählzeit: Rest seit ihrem Beginn
    expect(lastPulseLength(seq([[6]], { num: 6, den: 8 }), 2)).toBe(0.5);
    expect(lastPulseLength([], 4)).toBe(1);
  });
});
