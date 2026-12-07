import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import type { Meter } from "../meter";
import { distributeNotes } from "./melody";
import { accentIn, melodyFrictions } from "./melodyFit";
import { barMap, type TimelineItem } from "./progression";

const C = { tonic: "C", scale: "major" };
const n = (at: number, beats: number, pitch: number) => ({ at, beats, pitch, velocity: 100 });

describe("accentIn – Betonungsstufen aus der Takt-Abbildung", () => {
  const at = (meter: Meter, beats = 24, items?: TimelineItem[]) =>
    accentIn(barMap(items ?? [{ id: "a", chord: makeChord("C", "maj"), beats }], meter));
  const accents = (f: ReturnType<typeof accentIn>, beats: number[]) => beats.map((b) => f(b).accent);

  it("4/4: Eins, schwere 3, leichte 2 und 4, unbetont dazwischen; Zählzeit = Viertel", () => {
    const four = at({ num: 4, den: 4 });
    expect(accents(four, [0, 1, 2, 3, 1.5, 4, 5.25, 6])).toEqual(
      ["downbeat", "light", "strong", "light", "offbeat", "downbeat", "offbeat", "strong"]);
    expect([0, 1.5, 3].map((b) => four(b).pulse)).toEqual([1, 1, 1]);
  });

  it("3/4 und 2/4 ohne schwere Zählzeit; 6/4 mit schwerer 4", () => {
    expect(accents(at({ num: 3, den: 4 }), [0, 1, 2, 3])).toEqual(["downbeat", "light", "light", "downbeat"]);
    expect(accents(at({ num: 2, den: 4 }), [0, 1, 2])).toEqual(["downbeat", "light", "downbeat"]);
    expect(accents(at({ num: 6, den: 4 }), [0, 1, 2, 3, 4, 5])).toEqual(["downbeat", "light", "light", "strong", "light", "light"]);
  });

  it("x/8: Gruppenanfänge, 6/8 zweite Gruppe schwer, 9/8 alle leicht, 12/8 Mitte schwer; Zählzeit = Gruppe", () => {
    const six = at({ num: 6, den: 8 });
    expect(accents(six, [0, 0.5, 1, 1.5, 2, 3])).toEqual(["downbeat", "offbeat", "offbeat", "strong", "offbeat", "downbeat"]);
    expect([0, 1, 2].map((b) => six(b).pulse)).toEqual([1.5, 1.5, 1.5]);
    expect(accents(at({ num: 9, den: 8 }), [0, 1.5, 3, 3.5])).toEqual(["downbeat", "light", "light", "offbeat"]);
    expect(accents(at({ num: 12, den: 8 }), [0, 1.5, 3, 4.5])).toEqual(["downbeat", "light", "strong", "light"]);
    // 7/8 (2+2+3): die lange Gruppe ist schwer, ihre Zählzeit eine punktierte Viertel
    const seven = at({ num: 7, den: 8 });
    expect(accents(seven, [0, 1, 2, 2.5, 3])).toEqual(["downbeat", "light", "strong", "offbeat", "offbeat"]);
    expect([0, 1, 2, 3].map((b) => seven(b).pulse)).toEqual([1, 1, 1.5, 1.5]);
  });

  it("verkürzter Takt: Anfang = Eins, der Rest nach seiner Taktart bis zum Ende", () => {
    const items: TimelineItem[] = [
      { id: "a", chord: makeChord("C", "maj"), beats: 3 },
      { id: "b", chord: makeChord("G", "maj"), beats: 6, meter: { num: 6, den: 8 } },
    ];
    const f = at({ num: 4, den: 4 }, 0, items);
    // 4/4 verkürzt auf 3 Viertel: 1 leicht, 2 schwer; dann 6/8 ab Beat 3
    expect(accents(f, [0, 1, 2, 3, 4.5, 6])).toEqual(["downbeat", "light", "strong", "downbeat", "strong", "downbeat"]);
    expect(f(4.5).pulse).toBe(1.5);
  });
});

/** MIDI aus Tonname mit Oktave („c4“ = 60, „bb4“ = 70). */
const P = (name: string) => {
  const match = /^([a-g])(b|#)?(\d)$/.exec(name)!;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[match[1] as "c"] + (match[2] === "b" ? -1 : match[2] === "#" ? 1 : 0);
  return 12 * (Number(match[3]) + 1) + pc;
};
type Q = Parameters<typeof makeChord>[1];
/**
 * Lied aus Akkorden ([Grundton, Akkordart, Beats], null = N.C.) und Noten in Folge („e4:1“ = E4 eine Viertel); die
 * Noten werden lückenlos nacheinander gesetzt. Ergebnis: Reibungen als „Beat:Note/Gewicht“.
 */
function song(meter: Meter, chords: ([string, Q, number] | [null, null, number])[], melody: string, key = C): string[] {
  const items: TimelineItem[] = chords.map(([r, q, beats], i) => ({ id: `i${i}`, chord: r ? makeChord(r, q!) : null, beats }));
  let t = 0;
  const notes = melody.trim().split(/\s+/).map((tok) => {
    const [name, len] = tok.split(":");
    const note = { start: t, beats: Number(len), pitch: P(name), velocity: 90 };
    t += Number(len);
    return note;
  });
  const r = melodyFrictions(distributeNotes(items, notes), meter, key);
  return r.byNote.flat().map((f) => `${f.start}:${f.pitch}/${f.weight}`);
}

describe("Lehrbuch-Melodien mit üblicher Harmonisierung – keine Fehlmarkierung", () => {
  const FOUR: Meter = { num: 4, den: 4 };

  it("„Alle meine Entchen“ (4/4, C | C | F | C | F | C | G7 | C | G7 | C): Durchgänge auf 2 und 4 reiben nicht", () => {
    const chords: [string, Q, number][] = [
      ["C", "maj", 4], ["C", "maj", 4], ["F", "maj", 4], ["C", "maj", 4], ["F", "maj", 4],
      ["C", "maj", 4], ["G", "7", 4], ["C", "maj", 4], ["G", "7", 4], ["C", "maj", 4],
    ];
    const melody = `c4:1 d4:1 e4:1 f4:1  g4:2 g4:2  a4:1 a4:1 a4:1 a4:1  g4:4  a4:1 a4:1 a4:1 a4:1  g4:4
      f4:1 f4:1 f4:1 f4:1  e4:2 e4:2  d4:1 d4:1 d4:1 d4:1  c4:4`;
    expect(song(FOUR, chords, melody)).toEqual([]);
  });

  it("„Ode an die Freude“ in Achteln (Diminution, halbtaktig C G C G | C G C G–C): F auf 2 ist Durchgang", () => {
    const chords: [string, Q, number][] = [
      ["C", "maj", 2], ["G", "maj", 2], ["C", "maj", 2], ["G", "maj", 2],
      ["C", "maj", 2], ["G", "maj", 2], ["C", "maj", 2], ["G", "maj", 1], ["C", "maj", 1],
    ];
    const melody = `e4:.5 e4:.5 f4:.5 g4:.5  g4:.5 f4:.5 e4:.5 d4:.5  c4:.5 c4:.5 d4:.5 e4:.5  e4:.75 d4:.25 d4:1
      e4:.5 e4:.5 f4:.5 g4:.5  g4:.5 f4:.5 e4:.5 d4:.5  c4:.5 c4:.5 d4:.5 e4:.5  d4:.75 c4:.25 c4:1`;
    expect(song(FOUR, chords, melody)).toEqual([]);
  });

  it("„Ode an die Freude“ in Vierteln (C | G | C | G | C | G | C | G–C): betonter Durchgang F auf der schweren 3", () => {
    const chords: [string, Q, number][] = [
      ["C", "maj", 4], ["G", "maj", 4], ["C", "maj", 4], ["G", "maj", 4],
      ["C", "maj", 4], ["G", "maj", 4], ["C", "maj", 4], ["G", "maj", 2], ["C", "maj", 2],
    ];
    const melody = `e4:1 e4:1 f4:1 g4:1  g4:1 f4:1 e4:1 d4:1  c4:1 c4:1 d4:1 e4:1  e4:1.5 d4:.5 d4:2
      e4:1 e4:1 f4:1 g4:1  g4:1 f4:1 e4:1 d4:1  c4:1 c4:1 d4:1 e4:1  d4:1.5 c4:.5 c4:2`;
    // F auf Zählzeit 3 über C (Takt 1 und 5): kurz, stufenweise erreicht und verlassen = betonter Durchgang
    expect(song(FOUR, chords, melody)).toEqual([]);
  });

  it("„Happy Birthday“ (3/4 mit Auftakt im N.C.-Takt; C | G7 | G7 | C | C | F | C–G7 | C): leichte 2 und 3", () => {
    const chords: ([string, Q, number] | [null, null, number])[] = [
      [null, null, 3], ["C", "maj", 3], ["G", "7", 3], ["G", "7", 3], ["C", "maj", 3], ["C", "maj", 3],
      ["F", "maj", 3], ["C", "maj", 2], ["G", "7", 1], ["C", "maj", 3],
    ];
    const melody = `c4:2 g4:.75 g4:.25  a4:1 g4:1 c5:1  b4:2 g4:.75 g4:.25  a4:1 g4:1 d5:1  c5:2 g4:.75 g4:.25
      g5:1 e5:1 c5:1  b4:1 a4:1 f5:.75 f5:.25  e5:1 c5:1 d5:1  c5:3`;
    expect(song({ num: 3, den: 4 }, chords, melody)).toEqual([]);
  });

  it("„Row, Row, Row Your Boat“ (6/8, C … G7 | C): Achtel-Durchgänge und Nebentöne zwischen den Gruppen", () => {
    const chords: [string, Q, number][] = [
      ["C", "maj", 3], ["C", "maj", 3], ["C", "maj", 3], ["C", "maj", 3], ["C", "maj", 3], ["C", "maj", 3],
      ["G", "7", 3], ["C", "maj", 3],
    ];
    const melody = `c4:1.5 c4:1.5  c4:1 d4:.5 e4:1.5  e4:1 d4:.5 e4:1 f4:.5  g4:3
      c5:.5 c5:.5 c5:.5 g4:.5 g4:.5 g4:.5  e4:.5 e4:.5 e4:.5 c4:.5 c4:.5 c4:.5  g4:1 f4:.5 e4:1 d4:.5  c4:3`;
    expect(song({ num: 6, den: 8 }, chords, melody)).toEqual([]);
  });
});

describe("echte Reibungen bleiben", () => {
  const FOUR: Meter = { num: 4, den: 4 };
  it("Quarte über der Dur-Terz auf der Eins (F über C, lang)", () => {
    expect(song(FOUR, [["C", "maj", 4]], "f4:2 e4:2")).toEqual(["0:65/downbeat"]);
  });
  it("♭9 über Imaj7 auf der Eins (D♭ über Cmaj7)", () => {
    expect(song(FOUR, [["C", "maj7", 4]], "db5:1 c5:3")).toEqual(["0:73/downbeat"]);
  });
  it("lange Nicht-Akkordnote auf der schweren Zählzeit 3 (F über C, Halbe)", () => {
    expect(song(FOUR, [["C", "maj", 4]], "e4:2 f4:2")).toEqual(["2:65/strong"]);
  });
  it("kurze, angesprungene Nicht-Akkordnote auf der schweren Zählzeit 3 (C – F – E über C)", () => {
    expect(song(FOUR, [["C", "maj", 4]], "c4:2 f4:1 e4:1")).toEqual(["2:65/strong"]);
  });
  it("lange Nicht-Akkordnote auf einer leichten Zählzeit (F über C ab Zählzeit 2, punktierte Halbe)", () => {
    expect(song(FOUR, [["C", "maj", 4]], "e4:1 f4:3")).toEqual(["1:65/long"]);
  });
});

describe("melodyFrictions – Ableitung je Note und je Element", () => {
  const items: TimelineItem[] = [
    { id: "a", chord: makeChord("C", "maj"), beats: 4, melody: [n(0, 1, 64), n(1, 0.25, 65), n(1.25, 0.75, 67), n(2, 2, 65)] },
    { id: "b", chord: null, beats: 4, melody: [n(0, 2, 65)] },
    { id: "c", chord: makeChord("G", "7"), beats: 4, melody: [n(0, 4, 72)] },
  ];

  it("Reibungen nur, wo betont bzw. lang und weder Akkordton noch Spannung; N.C. ohne", () => {
    const r = melodyFrictions(items, { num: 4, den: 4 }, C);
    expect(r.notes.length).toBe(6);
    // F auf Zählzeit 2 (16tel zwischen E und G, leicht) ist Durchgang; F auf der schweren 3 (Halbe) über C reibt; F unter
    // N.C. nicht; C über G7 reibt
    expect(r.byNote.map((l) => l.length)).toEqual([0, 0, 0, 1, 0, 1]);
    expect(r.byItem.map((l) => l.length)).toEqual([1, 0, 1]);
    expect(r.byItem[0][0]).toMatchObject({ start: 2, weight: "strong", accent: "strong", pulse: 1 });
    expect(r.byItem[2][0]).toMatchObject({ kind: "friction", tone: "11", against: "3", weight: "downbeat" });
  });

  it("Tonart je Akkord: ♭9 über A7 ist Spannung, in einem F-Dur-Abschnitt wird F nicht zur Reibung über F", () => {
    const withKey: TimelineItem[] = [
      { id: "a", chord: makeChord("A", "7"), beats: 4, melody: [n(0, 1, 70)] },
      { id: "b", chord: makeChord("F", "maj"), beats: 4, key: { tonic: "F", scale: "major" }, melody: [n(0, 1, 70)] },
    ];
    const r = melodyFrictions(withKey, { num: 4, den: 4 }, C);
    expect(r.byItem[0]).toEqual([]);
    // B♭ über F-Dur: Quarte über der Terz → Reibung
    expect(r.byItem[1][0]).toMatchObject({ tone: "11", against: "3" });
  });

  it("ohne Melodie leer und ohne Rechenaufwand", () => {
    const r = melodyFrictions([{ id: "a", chord: makeChord("C", "maj"), beats: 4 }], { num: 4, den: 4 }, C);
    expect(r).toEqual({ notes: [], byNote: [], byItem: [[]] });
  });
});
