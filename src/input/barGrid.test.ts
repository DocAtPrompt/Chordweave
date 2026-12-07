import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import { barMap, type TimelineItem } from "../store/progression";
import { makeChord } from "../theory";
import { barSpanAt, barsFrom } from "./barGrid";

const M44: Meter = { num: 4, den: 4 };
const M78: Meter = { num: 7, den: 8, groups: [2, 2, 3] };
const item = (id: string, beats: number, meter?: Meter): TimelineItem => ({ id, chord: makeChord("C", "maj"), beats, ...(meter ? { meter } : {}) });

describe("Takte der Abbildung, vor 0 und hinter dem Ende fortgesetzt", () => {
  // 4/4 C(4) F(2,5) | 7/8 G(3,5): Takt 2 verkürzt (2,5), Takt 3 in 7/8 ab 6,5
  const bars = barMap([item("a", 4), item("b", 2.5), item("c", 3.5, M78)], M44);

  it("innerhalb der Folge: der Takt der Abbildung (auch verkürzt und nach dem Wechsel)", () => {
    expect(barSpanAt(bars, 0)).toMatchObject({ index: 0, start: 0, length: 4 });
    expect(barSpanAt(bars, 5)).toMatchObject({ index: 1, start: 4, length: 2.5 });
    expect(barSpanAt(bars, 6.5)).toMatchObject({ index: 2, start: 6.5, length: 3.5, meter: M78 });
  });

  it("hinter dem Ende in der zuletzt geltenden Taktart, vor 0 in der ersten", () => {
    expect(barSpanAt(bars, 10)).toMatchObject({ index: 3, start: 10, length: 3.5, meter: M78 });
    expect(barSpanAt(bars, 14)).toMatchObject({ index: 4, start: 13.5, length: 3.5 });
    expect(barSpanAt(bars, -0.5)).toMatchObject({ index: -1, start: -4, length: 4, meter: M44 });
    expect(barSpanAt(bars, -4)).toMatchObject({ index: -1, start: -4 });
  });

  it("barsFrom: lückenlose Folge von Takten ab dem Takt, der x enthält", () => {
    const it = barsFrom(bars, -1);
    const starts = Array.from({ length: 6 }, () => it.next().value!.start);
    expect(starts).toEqual([-4, 0, 4, 6.5, 10, 13.5]);
  });
});
