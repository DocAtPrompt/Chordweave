import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import type { TimelineItem } from "../store/progression";
import { leadsheetLayout, slashUnits, type LeadsheetBar } from "./layout";

const M44 = { num: 4, den: 4 } as const;

const items = (...beats: number[]): TimelineItem[] =>
  beats.map((b, i) => ({ id: `i${i}`, chord: makeChord("C", "maj"), beats: b }));

const bars = (l: ReturnType<typeof leadsheetLayout>) => l.lines.flatMap((line) => line.bars);
/** Kurzform eines Takts: je Ereignis „Index:Werte“, Bogen als „~“, Start mit „*“. */
const short = (bar: LeadsheetBar) =>
  bar.events
    .map((e) => `${e.kind === "rest" ? "R" : e.itemIndex}${e.start ? "*" : ""}:${e.parts.map((p) => p.duration + (p.tie ? "~" : "")).join(",")}`)
    .join(" ");

describe("leadsheetLayout", () => {
  it("leere Folge: keine Zeilen", () => {
    expect(leadsheetLayout([], M44)).toEqual({ meter: M44, bars: 0, lines: [], keys: [], keyMarks: [] });
  });

  it("ganze Takte: je Akkord eine ganze Note, letzter Takt mit Schlussstrich", () => {
    const l = leadsheetLayout(items(4, 4, 4, 4), M44);
    expect(l.bars).toBe(4);
    expect(l.lines).toHaveLength(1);
    expect(bars(l).map(short)).toEqual(["0*:w", "1*:w", "2*:w", "3*:w"]);
    expect(bars(l).map((b) => b.final)).toEqual([false, false, false, true]);
    expect(bars(l)[0].events[0]).toEqual({
      kind: "chord", itemIndex: 0, start: true, startBeat: 0, beats: 4,
      parts: [{ duration: "w", startBeat: 0, beats: 4, tie: false }],
    });
  });

  it("halbe Takte: zwei halbe Noten mit Startschlag", () => {
    const l = leadsheetLayout(items(2, 2), M44);
    const [bar] = bars(l);
    expect(short(bar)).toBe("0*:h 1*:h");
    expect(bar.events.map((e) => e.startBeat)).toEqual([0, 2]);
  });

  it("Akkord über drei Takte: ganze Noten mit Haltebögen, Start nur im ersten Takt", () => {
    const l = leadsheetLayout(items(12), M44);
    expect(bars(l).map(short)).toEqual(["0*:w~", "0:w~", "0:w"]);
  });

  it("sechs Schläge ab Taktanfang: ganze Note, Bogen, halbe Note", () => {
    expect(bars(leadsheetLayout(items(6, 2), M44)).map(short)).toEqual(["0*:w~", "0:h 1*:h"]);
  });

  it("sechs Schläge ab Schlag 2: Viertel + Halbe übergebunden, dann punktierte Halbe", () => {
    const l = leadsheetLayout(items(1, 6, 1), M44);
    expect(bars(l).map(short)).toEqual(["0*:q 1*:q~,h~", "1:hd 2*:q"]);
    expect(bars(l)[0].events[1].parts.map((p) => [p.startBeat, p.beats])).toEqual([[1, 1], [2, 2]]);
  });

  it("Werte verdecken die Taktmitte nicht: 2 Schläge ab Schlag 2 → Viertel + Viertel", () => {
    expect(bars(leadsheetLayout(items(1, 2, 1), M44)).map(short)).toEqual(["0*:q 1*:q~,q 2*:q"]);
  });

  it("punktierte Halbe nur ab Schlag 1", () => {
    expect(bars(leadsheetLayout(items(3, 1), M44)).map(short)).toEqual(["0*:hd 1*:q"]);
  });

  it("unvollständiger letzter Takt wird mit Pausen gefüllt", () => {
    expect(bars(leadsheetLayout(items(4, 1), M44)).map(short)).toEqual(["0*:w", "1*:q R:qr,hr"]);
    expect(bars(leadsheetLayout(items(3), M44)).map(short)).toEqual(["0*:hd R:qr"]);
    expect(bars(leadsheetLayout(items(2), M44)).map(short)).toEqual(["0*:h R:hr"]);
    const rest = bars(leadsheetLayout(items(1), M44))[0].events[1];
    expect(rest).toEqual({
      kind: "rest", itemIndex: -1, start: false, startBeat: 1, beats: 3,
      parts: [{ duration: "qr", startBeat: 1, beats: 1, tie: false }, { duration: "hr", startBeat: 2, beats: 2, tie: false }],
    });
  });

  it("Zeilenumbruch nach vier Takten, Taktnummer und Startschlag global", () => {
    const l = leadsheetLayout(items(4, 4, 4, 4, 4), M44);
    expect(l.lines.map((line) => line.bars.length)).toEqual([4, 1]);
    const last = l.lines[1].bars[0];
    expect([last.index, last.startBeat, last.final]).toEqual([4, 16, true]);
  });

  it("Takte pro Zeile einstellbar", () => {
    expect(leadsheetLayout(items(4, 4, 4), M44, { barsPerLine: 2 }).lines.map((line) => line.bars.length)).toEqual([2, 1]);
  });

  it("Taktart nicht fest verdrahtet (3 Schläge pro Takt)", () => {
    expect(bars(leadsheetLayout(items(3, 2), { num: 3, den: 4 })).map(short)).toEqual(["0*:hd", "1*:h R:qr"]);
  });
});

describe("slashUnits (4/4)", () => {
  const view = (bar: LeadsheetBar) => slashUnits(bar).map((u) => ({ beat: u.start, itemIndex: u.itemIndex, rest: u.rest }));
  it("ein Schrägstrich pro Schlag, Symbol am Akkordstart, Pausen markiert", () => {
    const l = leadsheetLayout(items(4, 2, 1), M44);
    const [first, second] = bars(l);
    expect(view(first)).toEqual([
      { beat: 0, itemIndex: 0, rest: false },
      { beat: 1, itemIndex: null, rest: false },
      { beat: 2, itemIndex: null, rest: false },
      { beat: 3, itemIndex: null, rest: false },
    ]);
    expect(view(second)).toEqual([
      { beat: 0, itemIndex: 1, rest: false },
      { beat: 1, itemIndex: null, rest: false },
      { beat: 2, itemIndex: 2, rest: false },
      { beat: 3, itemIndex: null, rest: true },
    ]);
  });

  it("Fortsetzung eines Akkords im neuen Takt ohne Symbol", () => {
    const [, second] = bars(leadsheetLayout(items(6, 2), M44));
    expect(slashUnits(second).map((s) => s.itemIndex)).toEqual([null, null, 1, null]);
  });
});

describe("leadsheetLayout – Tonartwechsel", () => {
  const C: Key = { tonic: "C", scale: "major" };
  const G: Key = { tonic: "G", scale: "major" };
  const Eb: Key = { tonic: "Eb", scale: "major" };
  /** Akkorde mit Längen; `keys[i]` = Wechsel am Akkord i. */
  const seq = (beats: number[], keys: Record<number, Key> = {}): TimelineItem[] =>
    beats.map((b, i) => ({ id: `i${i}`, chord: makeChord("C", "maj"), beats: b, ...(keys[i] ? { key: keys[i] } : {}) }));
  const notated = (l: ReturnType<typeof leadsheetLayout>) => bars(l).map((b) => b.key.tonic);

  it("ohne Wechsel: alle Takte in der Anfangstonart, keine Marken", () => {
    const l = leadsheetLayout(seq([4, 4]), M44, { key: Eb });
    expect(notated(l)).toEqual(["Eb", "Eb"]);
    expect(bars(l).map((b) => [b.keyFrom, b.doubleEnd])).toEqual([[null, false], [null, false]]);
    expect(l.keys).toEqual([Eb, Eb]);
    expect(l.keyMarks).toEqual([null, null]);
  });

  it("Standard ohne Tonart: C-Dur", () => {
    expect(bars(leadsheetLayout(seq([4]), M44))[0].key).toEqual(C);
  });

  it("Wechselakkord auf Zählzeit 1: Vorzeichenwechsel vor diesem Takt, Doppelstrich am Ende des Vortakts", () => {
    const l = leadsheetLayout(seq([4, 4, 4], { 1: G }), M44, { key: C });
    expect(notated(l)).toEqual(["C", "G", "G"]);
    expect(bars(l).map((b) => b.keyFrom?.tonic ?? null)).toEqual([null, "C", null]);
    expect(bars(l).map((b) => b.doubleEnd)).toEqual([true, false, false]);
    expect(l.keys.map((k) => k.tonic)).toEqual(["C", "G", "G"]);
    expect(l.keyMarks).toEqual([null, G, null]);
  });

  it("Wechselakkord mitten im Takt: Vorzeichenwechsel erst vor dem nächsten Takt", () => {
    // Takt 1: C (2) + Wechselakkord (2) → noch C notiert; Takt 2 in G
    const l = leadsheetLayout(seq([2, 2, 4], { 1: G }), M44, { key: C });
    expect(notated(l)).toEqual(["C", "G"]);
    expect(bars(l).map((b) => b.keyFrom?.tonic ?? null)).toEqual([null, "C"]);
    expect(bars(l)[0].doubleEnd).toBe(true);
    // geltende Tonart wechselt genau am Akkord
    expect(l.keys.map((k) => k.tonic)).toEqual(["C", "G", "G"]);
    expect(l.keyMarks).toEqual([null, G, null]);
  });

  it("Wechselakkord mitten im Takt, über die Taktgrenze gehalten: nächster Takt in der neuen Tonart", () => {
    const l = leadsheetLayout(seq([2, 6], { 1: G }), M44, { key: C });
    expect(notated(l)).toEqual(["C", "G"]);
  });

  it("Wechsel am Zeilenanfang: neue Tonart in der Folgezeile, Doppelstrich am Ende der Vorzeile", () => {
    const l = leadsheetLayout(seq([4, 4, 4, 4, 4, 4], { 4: Eb }), M44, { key: C });
    expect(l.lines[0].bars.map((b) => b.key.tonic)).toEqual(["C", "C", "C", "C"]);
    expect(l.lines[0].bars[3].doubleEnd).toBe(true);
    expect(l.lines[1].bars.map((b) => b.key.tonic)).toEqual(["Eb", "Eb"]);
    expect(l.lines[1].bars[0].keyFrom).toEqual(C);
  });

  it("mehrere Wechsel und Rückkehr", () => {
    const l = leadsheetLayout(seq([4, 4, 4, 4], { 1: G, 2: Eb, 3: C }), M44, { key: C });
    expect(notated(l)).toEqual(["C", "G", "Eb", "C"]);
    expect(bars(l).map((b) => b.keyFrom?.tonic ?? null)).toEqual([null, "C", "G", "Eb"]);
    expect(bars(l).map((b) => b.doubleEnd)).toEqual([true, true, true, false]);
    expect(l.keyMarks).toEqual([null, G, Eb, C]);
  });

  it("zwei Wechsel im selben Takt: der Takt danach in der zuletzt geltenden Tonart", () => {
    const l = leadsheetLayout(seq([1, 1, 2, 4], { 1: G, 2: Eb }), M44, { key: C });
    expect(notated(l)).toEqual(["C", "Eb"]);
    expect(bars(l)[1].keyFrom).toEqual(C);
    expect(l.keyMarks).toEqual([null, G, Eb, null]);
  });

  it("Wechsel am ersten Akkord (Bereich ab einem Wechsel): gilt als Anfangstonart, keine Marke", () => {
    const l = leadsheetLayout(seq([4, 4], { 0: G }), M44, { key: C });
    expect(notated(l)).toEqual(["G", "G"]);
    expect(bars(l)[0].keyFrom).toBeNull();
    expect(l.keyMarks).toEqual([null, null]);
  });

  it("Wechsel auf dieselbe Tonart (unbereinigt) wird nicht markiert", () => {
    const l = leadsheetLayout(seq([4, 4], { 1: { tonic: "C", scale: "major" } }), M44, { key: C });
    expect(bars(l).map((b) => [b.keyFrom, b.doubleEnd])).toEqual([[null, false], [null, false]]);
    expect(l.keyMarks).toEqual([null, null]);
  });
});
