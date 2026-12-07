import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Extension, type Quality } from "../theory/chords";
import { clearGripCache, findGrips, gripCost, gripMatches } from "./find";
import { buildGrip, gripId, gripNotes, parseGripId, type Grip } from "./grip";
import { GUITAR, UKULELE, type Instrument } from "./instruments";
import { timeLimit } from "../testing/timeLimit";

const ch = (root: string, quality: Quality, extensions: Extension[] = [], bass?: string): Chord =>
  makeChord(root, quality, { extensions, ...(bass ? { bass } : {}) });

const ids = (c: Chord, inst: Instrument) => findGrips(c, inst).grips.map(gripId);

describe("findGrips – übliche Gitarrengriffe auf Platz 1", () => {
  const cases: [string, Chord, string][] = [
    ["C", ch("C", "maj"), "x32010"],
    ["Am", ch("A", "m"), "x02210"],
    ["Dm", ch("D", "m"), "xx0231"],
    ["E7", ch("E", "7"), "020100"],
    ["Fmaj7", ch("F", "maj7"), "xx3210"],
    ["F", ch("F", "maj"), "133211"],
    ["Bm7♭5", ch("B", "m7b5"), "x2323x"],
    ["C/G", ch("C", "maj", [], "G"), "332010"],
    // weitere gängige Griffe
    ["D", ch("D", "maj"), "xx0232"],
    ["A", ch("A", "maj"), "x02220"],
    ["E", ch("E", "maj"), "022100"],
    ["Em", ch("E", "m"), "022000"],
    ["Am7", ch("A", "m7"), "x02010"],
    ["D7", ch("D", "7"), "xx0212"],
    ["G7", ch("G", "7"), "320001"],
    ["B7", ch("B", "7"), "x21202"],
    ["Cmaj7", ch("C", "maj7"), "x32000"],
    ["A7", ch("A", "7"), "x02020"],
    ["Bm", ch("B", "m"), "x24432"],
    ["Dmaj7", ch("D", "maj7"), "xx0222"],
  ];
  for (const [name, chord, expected] of cases) {
    it(`${name}: ${expected}`, () => {
      expect(ids(chord, GUITAR)[0]).toBe(expected);
    });
  }
  it("G: 320003 oder 320033 auf Platz 1–2", () => {
    const top = ids(ch("G", "maj"), GUITAR).slice(0, 2);
    expect(top.some((id) => id === "320003" || id === "320033")).toBe(true);
  });
});

describe("findGrips – übliche Ukulelegriffe auf Platz 1", () => {
  const cases: [string, Chord, string][] = [
    ["C", ch("C", "maj"), "0003"],
    ["G", ch("G", "maj"), "0232"],
    ["Am", ch("A", "m"), "2000"],
    ["F", ch("F", "maj"), "2010"],
    ["Cmaj7", ch("C", "maj7"), "0002"],
    // weitere gängige Griffe
    ["D", ch("D", "maj"), "2220"],
    ["A", ch("A", "maj"), "2100"],
    ["Dm", ch("D", "m"), "2210"],
    ["G7", ch("G", "7"), "0212"],
    ["C7", ch("C", "7"), "0001"],
    ["A7", ch("A", "7"), "0100"],
  ];
  for (const [name, chord, expected] of cases) {
    it(`${name}: ${expected}`, () => {
      expect(ids(chord, UKULELE)[0]).toBe(expected);
    });
  }
});

describe("findGrips – Auswahl", () => {
  it("höchstens 12 Griffe, ohne Doppelte, nach Bewertung sortiert", () => {
    const r = findGrips(ch("C", "maj"), GUITAR);
    expect(r.grips.length).toBeGreaterThan(3);
    expect(r.grips.length).toBeLessThanOrEqual(12);
    const all = r.grips.map(gripId);
    expect(new Set(all).size).toBe(all.length);
  });
  it("Liste nach Bewertung sortiert", () => {
    for (const c of [ch("C", "maj"), ch("C", "m"), ch("Bb", "7"), ch("F#", "m7b5")]) {
      const costs = findGrips(c, GUITAR).grips.map((g) => gripCost(g, c, GUITAR).total);
      for (let i = 1; i < costs.length; i++) expect(costs[i]).toBeGreaterThanOrEqual(costs[i - 1]);
    }
  });
  it("die besten Griffe bleiben trotz Lagen-Streuung erhalten (Cm x35543, B♭7 x13131)", () => {
    expect(ids(ch("C", "m"), GUITAR)).toContain("x35543");
    expect(ids(ch("Bb", "7"), GUITAR)).toContain("x13131");
  });
  it("Lagen gestreut: Griffe auch weiter oben am Hals", () => {
    const frets = findGrips(ch("C", "maj"), GUITAR).grips.map((g) => g.baseFret);
    expect(Math.max(...frets)).toBeGreaterThanOrEqual(7);
  });
  it("keine Teilgriffe eines besseren Griffs (x3201x neben x32010)", () => {
    expect(ids(ch("C", "maj"), GUITAR)).not.toContain("x3201x");
  });
  it("Fingersatz passt zum Griff", () => {
    const g = findGrips(ch("F", "maj"), GUITAR).grips[0];
    expect(g.barre).toEqual({ fret: 1, from: 0, to: 5 });
    expect(g.fingers).toEqual([1, 3, 4, 2, 1, 1]);
  });
});

describe("findGrips – Slash-Akkorde", () => {
  it("Gitarre: tiefster Ton ist der Slash-Bass, auch wenn er kein Akkordton ist", () => {
    const r = findGrips(ch("D", "maj", [], "F#"), GUITAR);
    expect(r.grips.length).toBeGreaterThan(0);
    expect(r.noBass).toBe(false);
    for (const g of r.grips) expect(gripNotes(g, GUITAR)[0] % 12).toBe(6);
    const am = findGrips(ch("A", "m", [], "G"), GUITAR);
    for (const g of am.grips) expect(gripNotes(g, GUITAR)[0] % 12).toBe(7);
  });
  it("Ukulele: Slash-Bass wird nicht gefordert → noBass", () => {
    const r = findGrips(ch("C", "maj", [], "G"), UKULELE);
    expect(r.noBass).toBe(true);
    expect(gripId(r.grips[0])).toBe("0003");
  });
  it("ohne Slash kein noBass", () => {
    expect(findGrips(ch("C", "maj"), UKULELE).noBass).toBe(false);
  });
});

describe("findGrips – Rückfall", () => {
  it("Ukulele C13(♯11,♭9): Optionen fallen weg, höchste zuerst, Hinweis als Daten", () => {
    const r = findGrips(ch("C", "7", ["b9", "#11", "13"]), UKULELE);
    expect(r.grips.length).toBeGreaterThan(0);
    expect(r.omitted).toEqual(["13"]);
  });
  it("natürliche Optionen fallen vor alterierten weg", () => {
    // 6 Pflicht-Tonklassen auf 4 Saiten (Grundton darf fehlen): 9 und 13 zuerst
    const r = findGrips(ch("C", "7", ["b9", "9", "#11", "13"]), UKULELE);
    expect(r.omitted).toEqual(["9", "13"]);
  });
  it("Akkord mit allen Optionen auf der Gitarre: Rückfall statt Fehler", () => {
    const r = findGrips(ch("C", "7", ["b9", "#9", "#11", "b13"]), GUITAR);
    expect(r.grips.length).toBeGreaterThan(0);
    expect(r.omitted.length).toBeGreaterThan(0);
  });
  it("ohne Rückfall ist omitted leer", () => {
    expect(findGrips(ch("G", "7", ["9"]), GUITAR).omitted).toEqual([]);
  });
});

describe("gripMatches", () => {
  it("gültige Griffe", () => {
    expect(gripMatches(parseGripId("x32010", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(true);
    expect(gripMatches(parseGripId("x35553", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(true);
    expect(gripMatches(parseGripId("332010", GUITAR)!, ch("C", "maj", [], "G"), GUITAR)).toBe(true);
    expect(gripMatches(parseGripId("0003", UKULELE)!, ch("C", "maj", [], "G"), UKULELE)).toBe(true);
  });
  it("fremder Ton, fehlender Pflichtton, falscher Bass", () => {
    expect(gripMatches(parseGripId("x32013", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(true);
    expect(gripMatches(parseGripId("x32012", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(false); // F♯ fremd
    expect(gripMatches(parseGripId("x32x1x", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(true); // Quinte optional
    expect(gripMatches(parseGripId("x32010", GUITAR)!, ch("C", "7"), GUITAR)).toBe(false); // ohne Septime
    expect(gripMatches(parseGripId("332010", GUITAR)!, ch("C", "maj"), GUITAR)).toBe(false); // G im Bass
    expect(gripMatches(parseGripId("x32010", GUITAR)!, ch("C", "maj", [], "G"), GUITAR)).toBe(false);
  });
  it("Spannweite, Fingerzahl, Saitenzahl, Instrument", () => {
    expect(gripMatches(buildGrip([null, 3, 2, 0, 1, 0])!, ch("C", "maj"), UKULELE)).toBe(false);
    expect(gripMatches({ frets: [null, 3, 7, null, null, null] }, ch("C", "maj"), GUITAR)).toBe(false);
    expect(gripMatches({ frets: [8, 10, 10, 9, 8, 8] }, ch("C", "maj"), GUITAR)).toBe(true);
    expect(gripMatches({ frets: [null, 3, 2, null, null, null] }, ch("C", "maj"), GUITAR)).toBe(false);
  });
  it("Ukulele: bei ≥ 5 Tonklassen darf der Grundton fehlen", () => {
    // 0201 = G D E B♭: C9 ohne Grundton
    expect(gripMatches(parseGripId("0201", UKULELE)!, ch("C", "7", ["9"]), UKULELE)).toBe(true);
    expect(gripMatches(parseGripId("0201", UKULELE)!, ch("C", "7"), UKULELE)).toBe(false);
  });
  it("Rückfall-Griffe passen zum Akkord (gemerkte Wahl bleibt gültig)", () => {
    const c = ch("C", "7", ["b9", "#11", "13"]);
    for (const g of findGrips(c, UKULELE).grips) expect(gripMatches(g, c, UKULELE)).toBe(true);
  });
});

describe("Zwischenspeicher", () => {
  it("gleiches Symbol + Instrument → dasselbe Ergebnis-Objekt", () => {
    clearGripCache();
    const a = findGrips(ch("E", "m7"), GUITAR);
    const b = findGrips(makeChord("E", "m7", { octave: 2, inversion: 1, voicing: "drop2" }), GUITAR);
    expect(b).toBe(a);
    expect(findGrips(ch("E", "m7"), UKULELE)).not.toBe(a);
    expect(findGrips(ch("E", "m7", [], "D"), GUITAR)).not.toBe(a);
  });
  it("Ergebnis ist tief eingefroren: Änderungsversuche scheitern, spätere Aufrufe bleiben gleich", () => {
    clearGripCache();
    const r = findGrips(ch("C", "maj"), GUITAR);
    const before = r.grips.map(gripId);
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.grips)).toBe(true);
    expect(Object.isFrozen(r.omitted)).toBe(true);
    for (const g of r.grips) {
      expect(Object.isFrozen(g)).toBe(true);
      expect(Object.isFrozen(g.frets)).toBe(true);
      expect(Object.isFrozen(g.fingers)).toBe(true);
      if (g.barre) expect(Object.isFrozen(g.barre)).toBe(true);
    }
    expect(() => (r.grips as Grip[]).reverse()).toThrow(TypeError);
    expect(() => ((r.grips[0].frets as (number | null)[])[1] = 0)).toThrow(TypeError);
    expect(findGrips(ch("C", "maj"), GUITAR).grips.map(gripId)).toEqual(before);
  });
  it("enharmonische Schreibweise ist ein eigener Eintrag, gleiche Griffe", () => {
    expect(ids(ch("C#", "m"), GUITAR)).toEqual(ids(ch("Db", "m"), GUITAR));
  });
});

describe("Laufzeit", () => {
  // Robust gegen Last (parallele Worker, svelte-check): Aufwärmen, dann je Akkord kalt (Zwischenspeicher geleert)
  // messen und den Median prüfen. Gemessen (2026-10-04): Median ≈ 0,2 ms, unter Last ≤ 0,4 ms, langsamster Fall
  // ≤ 30 ms – die Grenzen finden echte Regressionen (Faktor 10 und mehr), ohne unter Last zu flackern.
  it("findGrips ohne Zwischenspeicher: Median < 5 ms, jeder Fall < 250 ms (nach Aufwärmen)", () => {
    const warm = [ch("G", "7", ["9"]), ch("D", "m7"), ch("E", "maj"), ch("Ab", "m7b5")];
    for (let i = 0; i < 3; i++) {
      for (const c of warm) {
        clearGripCache();
        findGrips(c, GUITAR);
        findGrips(c, UKULELE);
      }
    }
    const chords = [
      ch("C", "maj"), ch("F#", "m7b5"), ch("Bb", "7", ["9", "13"]), ch("Eb", "maj7", ["9", "#11"]),
      ch("A", "7", ["b9", "#9", "#11", "b13"]), ch("D", "m"), ch("E", "7"), ch("F", "maj7"), ch("G", "maj", [], "B"),
      ch("Ab", "maj"), ch("B", "m7"), ch("C#", "m"), ch("Db", "maj7"), ch("Gb", "7"), ch("A", "m", ["9"]),
      ch("E", "m7", ["11"]), ch("D", "7", ["#9"]), ch("Bb", "m6"), ch("F", "dim7"), ch("C", "7", ["9", "13"], "E"),
    ];
    const times: number[] = [];
    for (const c of chords) {
      for (const inst of [GUITAR, UKULELE]) {
        clearGripCache();
        const t0 = performance.now();
        findGrips(c, inst);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    const median = (times[times.length / 2 - 1] + times[times.length / 2]) / 2;
    const worst = times[times.length - 1];
    console.log(`findGrips: Median ${median.toFixed(2)} ms, langsamster Fall ${worst.toFixed(1)} ms (${times.length} Messungen)`);
    expect(median).toBeLessThan(timeLimit(5));
    expect(worst).toBeLessThan(timeLimit(250));
  }, 30_000);
});
