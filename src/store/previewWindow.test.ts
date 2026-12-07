import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { previewWindow } from "./harmonize";
import type { TimelineItem } from "./progression";
import type { Meter } from "../meter";

const M44: Meter = { num: 4, den: 4 };
const item = (id: string, beats: number, extra: Partial<TimelineItem> = {}): TimelineItem => ({
  id, chord: makeChord("C", "maj"), beats, ...extra,
});

describe("previewWindow (Vorschau in der Taktlage der Timeline)", () => {
  it("ab dem ersten Element: kein Vorlauf", () => {
    const items = [item("a", 2), item("b", 2)];
    expect(previewWindow(items, M44, 0, 1)).toMatchObject({ start: 0, meter: M44 });
  });
  it("Element mitten im Takt: stummer Vorlauf vom Abschnittsanfang, Wiedergabe ab seinem Anfang", () => {
    const items = [item("a", 2, { patternId: "p", melody: [{ at: 0, beats: 1, pitch: 60, velocity: 90 }] }), item("b", 2), item("c", 4)];
    const w = previewWindow(items, M44, 1, 2);
    expect(w.start).toBe(2);
    expect(w.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(w.items[0]).toEqual({ id: "a", chord: null, beats: 2 });
  });
  it("Vorlauf beginnt am letzten Taktartwechsel, dessen Taktart gilt am Anfang", () => {
    const M34: Meter = { num: 3, den: 4 };
    const items = [item("a", 4), item("b", 3, { meter: M34 }), item("c", 1), item("d", 2)];
    const w = previewWindow(items, M44, 3, 3);
    expect(w.items.map((i) => i.id)).toEqual(["b", "c", "d"]);
    expect(w.meter).toEqual(M34);
    expect(w.items[0].meter).toBeUndefined();
    expect(w.start).toBe(4);
  });
  it("eine hineinklingende Note klingt ab dem Anfang des gespielten Elements, nicht im Vorlauf", () => {
    const items = [item("a", 2, { melody: [{ at: 0, beats: 3, pitch: 67, velocity: 90 }] }), item("b", 2)];
    const w = previewWindow(items, M44, 1, 1);
    expect(w.items[0].melody).toBeUndefined();
    expect(w.items[1].melody).toEqual([{ at: 0, beats: 1, pitch: 67, velocity: 90 }]);
  });
});
