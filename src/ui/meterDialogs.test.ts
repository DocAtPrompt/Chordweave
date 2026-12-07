import { describe, expect, it } from "vitest";
import { METERS, type Meter } from "../meter";
import { barMap, type TimelineItem } from "../store/progression";
import { makeChord } from "../theory";
import {
  groupsValue, lengthUnits, loopCell, meterBaseValue, meterChangeHint, meterChoices, meterValue, parseMeterValue, rulerBars, withGroups,
} from "./meterDialogs";

const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });
const item = (id: string, beats: number, meter?: Meter): TimelineItem => ({ id, chord: makeChord("C", "maj"), beats, ...(meter ? { meter } : {}) });

describe("Auswahlliste der Taktarten (Kopfleiste)", () => {
  it("alle Taktarten, wählbare Gruppierungen einzeln, Vorgabe zuerst, Normalform", () => {
    expect(meterChoices().map(meterValue)).toEqual([
      "2/4", "3/4", "4/4", "5/4", "6/4", "7/4", "5/8", "5/8:2+3", "6/8", "7/8", "7/8:2+3+2", "7/8:3+2+2", "9/8", "12/8",
    ]);
    for (const x of METERS) expect(meterChoices()).toContainEqual(x);
  });
  it("Wert hin und zurück; Vorgabe-Gruppierung ohne Zusatz; Ungültiges → null", () => {
    for (const x of meterChoices()) expect(parseMeterValue(meterValue(x))).toEqual(x);
    expect(meterValue(m(7, 8, [2, 2, 3]))).toBe("7/8");
    expect(meterValue(m(6, 8, [3, 3]))).toBe("6/8");
    expect(parseMeterValue("7/8:9")).toEqual(m(7, 8));
    expect(parseMeterValue("8/4")).toBeNull();
    expect(parseMeterValue("x")).toBeNull();
    expect(parseMeterValue("")).toBeNull();
  });
  it("Dialog: Taktart ohne Gruppierung, Gruppierung getrennt", () => {
    expect(meterBaseValue(m(7, 8, [3, 2, 2]))).toBe("7/8");
    expect(groupsValue(m(7, 8, [3, 2, 2]))).toBe("3+2+2");
    expect(groupsValue(m(7, 8))).toBe("2+2+3");
    expect(groupsValue(m(3, 4))).toBe("");
    expect(withGroups(m(7, 8), "3+2+2")).toEqual(m(7, 8, [3, 2, 2]));
    expect(withGroups(m(7, 8, [3, 2, 2]), "2+2+3")).toEqual(m(7, 8));
    expect(withGroups(m(5, 8), "4+1")).toEqual(m(5, 8));
  });
});

describe("Hinweis im Dialog „Taktart ab hier …“", () => {
  const items = [item("a", 4), item("b", 2), item("c", 3.5, m(7, 8)), item("d", 4)];
  it("gleiche Taktart → unverändert (auch gleiche Gruppierung in anderer Schreibweise)", () => {
    expect(meterChangeHint(items, m(4, 4), 1, m(4, 4)).kind).toBe("unchanged");
    expect(meterChangeHint(items, m(4, 4), 2, m(7, 8, [2, 2, 3])).kind).toBe("unchanged");
  });
  it("erster Akkord: Anfangstaktart", () => {
    expect(meterChangeHint(items, m(4, 4), 0, m(3, 4)).kind).toBe("start");
  });
  it("Wechsel auf die Taktart davor: entfällt, wenn der Akkord ohnehin auf einem Taktanfang läge", () => {
    const aligned = [item("a", 4), item("b", 4), item("c", 3.5, m(7, 8)), item("d", 4)];
    expect(meterChangeHint(aligned, m(4, 4), 2, m(4, 4)).kind).toBe("merge");
  });
  it("Wechsel auf die Taktart davor mitten im Takt: bleibt als Taktanfang (neuer Abschnitt, nichts wird neu verkürzt)", () => {
    // c beginnt bei 6 (ohne Wechsel mitten im zweiten 4/4-Takt)
    expect(meterChangeHint(items, m(4, 4), 2, m(4, 4)).kind).toBe("newSection");
  });
  it("gleiche Taktart an einem Akkord mitten im Takt: neuer Takt ab hier (Taktanfang hier)", () => {
    const mid = [item("a", 2), item("b", 4)];
    expect(meterChangeHint(mid, m(4, 4), 1, m(4, 4))).toEqual({ kind: "shortens", shortBeats: 2, before: m(4, 4) });
  });
  it("Akkord mitten im Takt: der Takt davor wird verkürzt (Länge in Vierteln, Taktart davor)", () => {
    const mid = [item("a", 2), item("b", 4)];
    expect(meterChangeHint(mid, m(4, 4), 1, m(6, 8))).toEqual({ kind: "shortens", shortBeats: 2, before: m(4, 4) });
    const later = [item("a", 4), item("b", 1), item("c", 4)];
    expect(meterChangeHint(later, m(3, 4), 2, m(4, 4))).toEqual({ kind: "shortens", shortBeats: 2, before: m(3, 4) });
  });
  it("Akkord am Taktanfang: neuer Abschnitt ohne Verkürzung", () => {
    expect(meterChangeHint(items, m(4, 4), 3, m(5, 4)).kind).toBe("newSection");
    expect(meterChangeHint(items, m(4, 4), 1, m(3, 4)).kind).toBe("newSection");
  });
});

describe("Länge in Zählzeit-Einheiten", () => {
  it("x/4 Viertel, x/8 Achtel", () => {
    expect(lengthUnits(3, m(3, 4))).toBe(3);
    expect(lengthUnits(3, m(6, 8))).toBe(6);
    expect(lengthUnits(3.5, m(7, 8))).toBe(7);
    expect(lengthUnits(1.5, m(4, 4))).toBe(1.5);
  });
});

describe("Lineal", () => {
  it("leere Folge: mindestens 4 Takte plus einer", () => {
    const bars = rulerBars(barMap([], m(3, 4)), 4);
    expect(bars.map((b) => b.start)).toEqual([0, 3, 6, 9, 12]);
    expect(bars.every((b) => !b.short && b.meter.num === 3)).toBe(true);
    expect(bars[1].pulses).toEqual([3, 4, 5]);
  });
  it("lange Folge: alle Takte der barMap plus ein leerer in der letzten Taktart", () => {
    const items = [item("a", 4), item("b", 2), item("c", 3.5, m(7, 8)), item("d", 4), item("e", 4), item("f", 4)];
    const map = barMap(items, m(4, 4));
    const bars = rulerBars(map, 4);
    expect(bars.length).toBe(map.length + 1);
    expect(bars.slice(0, map.length)).toEqual(map);
    const last = map[map.length - 1];
    expect(bars[bars.length - 1]).toEqual({ start: last.start + last.length, length: 3.5, meter: last.meter, short: false, pulses: [last.start + 3.5, last.start + 4.5, last.start + 5.5] });
  });
  it("verkürzter Takt bleibt verkürzt", () => {
    const bars = rulerBars(barMap([item("a", 2), item("b", 3, m(3, 4))], m(4, 4)), 4);
    expect(bars[0]).toMatchObject({ start: 0, length: 2, short: true });
    expect(bars[1]).toMatchObject({ start: 2, length: 3, short: false });
  });
});

describe("Loop-Raster im Lineal", () => {
  const bars = rulerBars(barMap([item("a", 2), item("b", 3.5, m(7, 8)), item("c", 3, m(3, 4))], m(4, 4)), 4);
  it("Zelle = Zählzeit-Einheit ab Taktanfang", () => {
    expect(loopCell(bars, 0.7)).toEqual({ start: 0, end: 1 });
    expect(loopCell(bars, 1.9)).toEqual({ start: 1, end: 2 });
    expect(loopCell(bars, 2.2)).toEqual({ start: 2, end: 2.5 });
    expect(loopCell(bars, 5.4)).toEqual({ start: 5, end: 5.5 });
    expect(loopCell(bars, 5.6)).toEqual({ start: 5.5, end: 6.5 });
  });
  it("Zelle endet spätestens am Taktende (verkürzter Takt)", () => {
    const short = rulerBars(barMap([item("a", 1.5), item("b", 3, m(3, 4))], m(4, 4)), 4);
    expect(loopCell(short, 1.2)).toEqual({ start: 1, end: 1.5 });
  });
  it("vor dem Anfang: erste Zelle; hinter dem Lineal: Zellen der letzten Taktart", () => {
    expect(loopCell(bars, -3)).toEqual({ start: 0, end: 1 });
    const last = bars[bars.length - 1];
    expect(loopCell(bars, last.start + last.length + 0.2)).toEqual({ start: last.start + last.length, end: last.start + last.length + 1 });
  });
});
