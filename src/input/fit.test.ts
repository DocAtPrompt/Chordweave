import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Key } from "../theory";
import { fitAgainst } from "./fit";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const pcs = (...names: number[]) => names;
const ch = (root: string, q: Chord["quality"], extra: Partial<Chord> = {}) => makeChord(root, q, extra);

describe("fitAgainst – grün", () => {
  it("gleiche Tonklassen", () => {
    const r = fitAgainst(pcs(0, 4, 7), ch("C", "maj"), C);
    expect(r).toEqual({ fit: "match", reason: { kind: "same" }, clashing: [] });
    expect(fitAgainst(pcs(4, 7, 11, 0), ch("C", "maj7"), C).fit).toBe("match");
  });
  it("Kern ohne Quinte", () => {
    const r = fitAgainst(pcs(0, 4, 10), ch("C", "7"), C);
    expect(r).toEqual({ fit: "match", reason: { kind: "core" }, clashing: [] });
    expect(fitAgainst(pcs(0, 4, 10, 2), ch("C", "7", { extensions: ["9"] }), C).fit).toBe("match");
  });
});

describe("fitAgainst – leitereigene Septime über einem Dreiklang", () => {
  it("Cmaj7 über C in C-Dur ist gelb „+maj7“, G7 über G „+7“", () => {
    const r = fitAgainst(pcs(0, 4, 7, 11), ch("C", "maj"), C, ch("C", "maj7"));
    expect(r).toEqual({ fit: "fits", reason: { kind: "options", options: [], seventh: "maj7" }, clashing: [] });
    expect(fitAgainst(pcs(7, 11, 2, 5), ch("G", "maj"), C).reason).toEqual({ kind: "options", options: [], seventh: "7" });
    expect(fitAgainst(pcs(9, 0, 4, 7), ch("A", "m"), C).reason).toEqual({ kind: "options", options: [], seventh: "7" });
    expect(fitAgainst(pcs(0, 4, 7, 11, 2), ch("C", "maj"), C).reason).toEqual({ kind: "options", options: ["9"], seventh: "maj7" });
  });
  it("leiterfremde Septime bleibt rot (C7 über C in C-Dur)", () => {
    const r = fitAgainst(pcs(0, 4, 7, 10), ch("C", "maj"), C, ch("C", "7"));
    expect(r.fit).toBe("clash");
    expect(r.clashing).toEqual([10]);
  });
  it("Zwischendominante: Septime gegen die Tonleiter des Ziels (A7 über A als V/ii in C)", () => {
    expect(fitAgainst(pcs(9, 1, 4, 7), ch("A", "maj"), C).fit).toBe("fits");
  });
  it("keine Septime über Akkorden, die schon eine haben, oder Sextakkorden", () => {
    expect(fitAgainst(pcs(0, 4, 7, 9, 11), ch("C", "6"), C).fit).toBe("clash");
  });
});

describe("fitAgainst – gelb", () => {
  it("nur Akkordtöne", () => {
    expect(fitAgainst(pcs(0, 4, 7), ch("C", "maj7"), C)).toEqual({ fit: "fits", reason: { kind: "chordTones" }, clashing: [] });
  });
  it("Vertreter derselben Funktion", () => {
    const r = fitAgainst(pcs(9, 0, 4, 7), ch("C", "maj7"), C, ch("A", "m7"));
    expect(r).toEqual({
      fit: "fits",
      reason: { kind: "substitute", played: "Am7", running: "Cmaj7", func: "T" },
      clashing: [],
    });
  });
  it("Vertreter: der laufende Akkord mit Slash wie überall (neue Darstellung, Umkehrung = Bass)", () => {
    const running: Chord = { ...ch("C", "maj7", { inversion: 1 }), split: true };
    const r = fitAgainst(pcs(9, 0, 4, 7), running, C, ch("A", "m7"));
    expect(r.reason).toEqual({ kind: "substitute", played: "Am7", running: "Cmaj7/E", func: "T" });
  });
  it("passende Optionen gegen die Tonleiter", () => {
    const nine = fitAgainst(pcs(0, 4, 7, 2), ch("C", "maj"), C);
    expect(nine).toEqual({ fit: "fits", reason: { kind: "options", options: ["9"] }, clashing: [] });
    const dm = fitAgainst(pcs(2, 5, 9, 0, 4, 7), ch("D", "m7"), C);
    expect(dm.reason).toEqual({ kind: "options", options: ["9", "11"] });
    expect(fitAgainst(pcs(5, 9, 0, 4, 11), ch("F", "maj7"), C).reason).toEqual({ kind: "options", options: ["#11"] });
  });
  it("Dominanten: alterierte Optionen, wenn sie zur Tonleiter passen", () => {
    expect(fitAgainst(pcs(4, 8, 11, 2, 5), ch("E", "7"), Am).reason).toEqual({ kind: "options", options: ["b9"] });
    // A7 = V/ii in C: Optionen gegen d-Moll
    expect(fitAgainst(pcs(9, 1, 4, 7, 10), ch("A", "7"), C).reason).toEqual({ kind: "options", options: ["b9"] });
  });
});

describe("fitAgainst – rot", () => {
  it("nennt die reibenden Töne", () => {
    const r = fitAgainst(pcs(0, 4, 7, 6), ch("C", "maj"), C);
    expect(r).toEqual({ fit: "clash", reason: { kind: "clash", notes: ["Gb"] }, clashing: [6] });
  });

  it("schreibt reibende Töne wie im erkannten Akkord", () => {
    const played = ch("C", "maj", { extensions: ["#11"] });
    const r = fitAgainst(pcs(0, 4, 7, 6), ch("C", "maj7"), C, played);
    expect(r.reason).toEqual({ kind: "clash", notes: ["F#"] });
    // Töne des erkannten Slash-Akkords
    const slash = ch("D", "maj", { bass: "C" });
    expect(fitAgainst(pcs(0, 2, 6, 9), ch("C", "maj"), C, slash).reason).toEqual({ kind: "clash", notes: ["F#"] });
  });
  it("Quarte über großer Terz und ♭9 außerhalb der Tonleiter reiben", () => {
    expect(fitAgainst(pcs(0, 4, 7, 5), ch("C", "maj"), C).clashing).toEqual([5]);
    const g = fitAgainst(pcs(7, 11, 2, 5, 8), ch("G", "7"), C);
    expect(g.fit).toBe("clash");
    expect(g.clashing).toEqual([8]);
  });
  it("mehrere reibende Töne", () => {
    const r = fitAgainst(pcs(1, 3, 0), ch("C", "maj"), C);
    expect(r.clashing).toEqual([1, 3]);
    expect(r.reason).toEqual({ kind: "clash", notes: ["Db", "Eb"] });
  });
  it("ein Akkord anderer Funktion ist kein Vertreter", () => {
    const r = fitAgainst(pcs(7, 11, 2, 5), ch("C", "maj"), C, ch("G", "7"));
    expect(r.fit).toBe("clash");
    expect(r.clashing).toEqual([5]); // D ist als None erlaubt, B als leitereigene große Septime
  });
});
