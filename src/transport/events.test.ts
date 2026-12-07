import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { insertItem, type TimelineItem } from "../store/progression";
import { beatsToSeconds, buildEvents, clipEvents, toScheduled } from "./events";

function items(): TimelineItem[] {
  let it: TimelineItem[] = [];
  it = insertItem(it, 0, makeChord("C", "maj"), 4);
  it = insertItem(it, 1, makeChord("G", "maj", { octave: 3 }), 2);
  return it;
}

describe("buildEvents", () => {
  it("erzeugt Blockakkorde mit Zeit in Beats", () => {
    const ev = buildEvents(items());
    expect(ev).toHaveLength(6);
    expect(ev[0]).toMatchObject({ midi: 60, time: 0 });
    expect(ev[0].duration).toBeCloseTo(3.98);
    expect(ev[3]).toMatchObject({ midi: 55, time: 4 });
  });
});

describe("clipEvents", () => {
  it("schneidet auf den Loop-Bereich zu und verschiebt nach 0", () => {
    const ev = clipEvents(buildEvents(items()), 2, 5);
    expect(ev).toHaveLength(6);
    expect(ev[0]).toMatchObject({ time: 0 });
    expect(ev[0].duration).toBeCloseTo(1.98);
    expect(ev[3]).toMatchObject({ time: 2 });
    expect(ev[3].duration).toBeCloseTo(0.98);
  });
  it("lässt am Loop-Ende eine kleine Lücke", () => {
    const ev = clipEvents(buildEvents(items()), 0, 3);
    expect(ev).toHaveLength(3);
    for (const e of ev) expect(e.time + e.duration).toBeLessThan(3);
    expect(ev[0].duration).toBeCloseTo(2.98);
  });
  it("verwirft Reststücke, die kürzer als die Lücke wären", () => {
    expect(clipEvents(buildEvents(items()), 3.99, 4.01)).toHaveLength(0);
  });
  it("lässt Ereignisse außerhalb weg", () => {
    expect(clipEvents(buildEvents(items()), 4, 6)).toHaveLength(3);
  });
});

describe("toScheduled", () => {
  it("zerlegt Noten in Note-On und Note-Off als eigene Ereignisse", () => {
    const s = toScheduled([{ midi: 60, time: 1, duration: 2, velocity: 0.5 }]);
    expect(s).toEqual([
      { time: 1, midi: 60, velocity: 0.5, type: "on" },
      { time: 3, midi: 60, velocity: 0, type: "off" },
    ]);
  });
  it("sortiert nach Zeit, Note-Offs vor Note-Ons bei gleicher Zeit", () => {
    const s = toScheduled([
      { midi: 62, time: 2, duration: 1, velocity: 0.8 },
      { midi: 60, time: 0, duration: 2, velocity: 0.8 },
    ]);
    expect(s.map((e) => [e.time, e.type, e.midi])).toEqual([
      [0, "on", 60],
      [2, "off", 60],
      [2, "on", 62],
      [3, "off", 62],
    ]);
  });
});

describe("beatsToSeconds", () => {
  it("rechnet mit dem Tempo", () => {
    expect(beatsToSeconds(4, 120)).toBe(2);
  });
});
