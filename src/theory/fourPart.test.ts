import { describe, expect, it } from "vitest";
import { makeChord } from "./chords";
import { chordTones, roleOf } from "./chordTones";
import { fourPartRequired, fourPartShapes, fourPartValid } from "./fourPart";

const pcs = (offsets: number[]) => offsets.map((o) => o % 12).sort((a, b) => a - b);

describe("Akkordtöne und Funktionen", () => {
  it("Terz, Quinte, Septime, Sexte, Optionen", () => {
    expect(chordTones(makeChord("C", "7", { extensions: ["9"] })).map((t) => t.role)).toEqual(["root", "third", "fifth", "seventh", "ext"]);
    expect(roleOf(makeChord("C", "6"), 9)).toBe("sixth");
    expect(roleOf(makeChord("C", "sus4"), 5)).toBe("third");
    expect(roleOf(makeChord("C", "dim7"), 9)).toBe("seventh");
    expect(roleOf(makeChord("C", "maj"), 2)).toBeNull();
  });
});

describe("vierstimmiger Satz – Pflichttöne und Verdopplung", () => {
  it("Dreiklang: Terz Pflicht, Grundton im Bass", () => {
    expect(fourPartRequired(makeChord("C", "maj"))).toEqual([4]);
  });
  it("Septakkord: Terz und Septime; Sextakkord des Septakkords ohne Terz", () => {
    expect(fourPartRequired(makeChord("G", "7"))).toEqual([4, 10]);
    expect(fourPartRequired(makeChord("G", "7", { inversion: 1 }))).toEqual([10]);
  });
  it("Optionen ersetzen die Quinte; bei Platzmangel zählt die höchste Option", () => {
    expect(fourPartRequired(makeChord("G", "7", { extensions: ["9"] }))).toEqual([4, 10, 2]);
    expect(fourPartRequired(makeChord("G", "7", { extensions: ["9", "13"] }))).toEqual([4, 10, 9]);
  });
  it("Dreiklang in Grundstellung: vollständig mit Grundtonverdopplung, ohne Quinte mit verdreifachtem Grundton", () => {
    const shapes = fourPartShapes(makeChord("C", "maj"));
    const sets = new Set(shapes.map((s) => pcs(s.offsets).join(",")));
    expect(sets.has("0,4,7")).toBe(true);
    expect(sets.has("0,0,4")).toBe(true);
    expect(sets.has("4,4,7")).toBe(true); // Terzverdopplung (bewertet, nicht verboten)
    expect(sets.has("0,7,7")).toBe(false); // ohne Terz
    for (const s of shapes) {
      expect(s.offsets[2] - s.offsets[0]).toBeLessThanOrEqual(12);
      expect(s.offsets[0]).toBeGreaterThanOrEqual(0);
      expect(s.offsets[0]).toBeLessThan(12);
    }
  });
  it("Septime und Optionen nie verdoppelt", () => {
    for (const s of fourPartShapes(makeChord("G", "7", { extensions: ["9"] }))) {
      expect(pcs(s.offsets).filter((p) => p === 5).length).toBeLessThanOrEqual(1);
      expect(pcs(s.offsets).filter((p) => p === 2).length).toBeLessThanOrEqual(1);
      expect(s.counts.seventh).toBe(1);
    }
  });
  it("Gültigkeit gespeicherter Oberstimmen", () => {
    const am = makeChord("A", "m", { split: true });
    expect(fourPartValid(am, [3, 7, 15])).toBe(true);
    expect(fourPartValid(am, [3, 7, 19])).toBe(false); // weiter als eine Oktave
    expect(fourPartValid(am, [0, 7, 12])).toBe(false); // ohne Terz
    expect(fourPartValid(am, [3, 6, 15])).toBe(false); // akkordfremd
    expect(fourPartValid({ ...am, voicing: "drop2" }, [3, 7, 15])).toBe(false);
    expect(fourPartValid(makeChord("G", "7"), [10, 16, 22])).toBe(false); // Septime verdoppelt
    expect(fourPartValid(makeChord("G", "7"), [4, 10, 16])).toBe(true); // Terz doppelt: erst im Zusammenhang ein Leitton
  });
});
