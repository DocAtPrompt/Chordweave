import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { barMap, insertItem, type TimelineItem } from "../store/progression";
import { presetCopy } from "./presets";
import { renderEvents } from "./render";
import { hitTimes, melodyHits } from "./probe";
import { melodyEvents } from "../transport/events";

describe("hitTimes (Mess-Helfer für die Browser-Prüfung)", () => {
  it("Anschläge je Zeitpunkt mit Takt · Zählzeit, Velocity und Tonzahl", () => {
    const items: TimelineItem[] = insertItem([], 0, makeChord("C", "maj"), 6);
    const meter = { num: 6, den: 8 } as const;
    const ballad = presetCopy("ballad68");
    const ev = renderEvents(items, { patterns: [ballad], defaultPatternId: ballad.id, bpm: 120, seed: 1, meter });
    const hits = hitTimes(ev, barMap(items, meter));
    expect(hits.map((h) => h.beat)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
    expect(hits[0]).toEqual({ beat: 0, bar: 1, count: 1, velocity: 0.95, notes: 3, part: "chord" });
    expect(hits[3]).toMatchObject({ beat: 1.5, bar: 1, count: 2, velocity: 0.8 });
    expect(hits[1].velocity).toBe(0.55);
    expect(hitTimes(ev, barMap(items, meter), 3, 4).map((h) => h.beat)).toEqual([3, 3.5]);
  });
});

describe("melodyHits – Melodie-Anschläge", () => {
  it("nur Melodie-Ereignisse, mit Takt · Zählzeit, Länge und Kanal", () => {
    const items: TimelineItem[] = [{ id: "a", chord: makeChord("C", "maj"), beats: 6 }];
    const ev = [
      { midi: 60, time: 0, duration: 1, velocity: 0.8 },
      ...melodyEvents([{ start: 0, beats: 1.5, pitch: 72, velocity: 127 }, { start: 1.5, beats: 0.5, pitch: 74, velocity: 64 }]),
    ];
    const hits = melodyHits(ev, barMap(items, { num: 6, den: 8 }), 2);
    expect(hits).toEqual([
      { beat: 0, beats: 1.48, bar: 1, count: 1, pitch: 72, velocity: 1, channel: 2 },
      { beat: 1.5, beats: 0.48, bar: 1, count: 2, pitch: 74, velocity: 0.504, channel: 2 },
    ]);
  });
});
