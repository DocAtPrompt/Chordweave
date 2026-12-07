import { describe, expect, it } from "vitest";
import { analyze } from "../../theory/analysis";
import { makeChord, type Quality } from "../../theory/chords";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { analysisText } from "./analysis";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const de = (root: string, q: Quality, key: Key) => analysisText(makeFmt("de"), analyze(makeChord(root, q), key));
const en = (root: string, q: Quality, key: Key) => analysisText(makeFmt("en"), analyze(makeChord(root, q), key));

describe("analysisText", () => {
  it("leitereigen", () => {
    expect(de("D", "m7", C)).toBe("ii7: leitereigen · Subdominante");
    expect(de("G", "7", C)).toBe("V7: leitereigen · Dominante");
    expect(en("D", "m7", C)).toBe("ii7: diatonic · Subdominant");
  });
  it("Dominante aus harmonisch Moll", () => {
    expect(de("E", "7", Am)).toBe("V7: Dominante aus harmonisch Moll · Dominante");
    expect(de("G#", "dim7", Am)).toBe("vii°7: Dominante aus harmonisch Moll · Dominante");
    expect(en("E", "7", Am)).toBe("V7: dominant from harmonic minor · Dominant");
  });
  it("Neapolitaner", () => {
    expect(de("Db", "maj", C)).toBe("Neapolitaner: Subdominante mit ♭2, führt zur Dominante");
    expect(en("Db", "maj", C)).toBe("Neapolitan: predominant chord on ♭II, leads to the dominant");
  });
  it("Zwischendominante", () => {
    expect(de("A", "7", C)).toBe("V7/ii: Zwischendominante, löst nach Dm auf");
    expect(en("A", "7", C)).toBe("V7/ii: secondary dominant, resolves to Dm");
  });
  it("Tritonus-Substitution", () => {
    expect(de("Db", "7", C)).toBe("subV7: Tritonus-Substitution für G7, löst chromatisch abwärts nach C auf");
    expect(de("Eb", "7", C)).toBe("subV7/ii: Tritonus-Substitution für A7, löst chromatisch abwärts nach Dm auf");
    expect(en("Db", "7", C)).toBe("subV7: tritone substitution for G7, resolves down a half step to C");
  });
  it("geborgt", () => {
    expect(de("F", "m", C)).toBe("iv: geborgt aus Moll (Äolisch) (Modal Interchange)");
    expect(de("C", "aug", Am)).toBe("♭III+: geborgt aus Harmonisch Moll (Modal Interchange)");
    expect(de("F", "7", C)).toBe("IV7: geborgt aus Dorisch (Modal Interchange)");
    expect(de("Bb", "7", C)).toBe("♭VII7: geborgt aus Moll (Äolisch) (Modal Interchange)");
    expect(en("F", "7", C)).toBe("IV7: borrowed from Dorian – modal interchange");
    expect(en("F", "m", C)).toBe("iv: borrowed from minor (Aeolian) – modal interchange");
    expect(en("C", "aug", Am)).toBe("♭III+: borrowed from harmonic minor – modal interchange");
  });
  it("verminderter Durchgang", () => {
    expect(de("C#", "dim7", C)).toBe("♯i°7: verminderter Durchgangsakkord, führt halbtonaufwärts nach Dm");
    expect(en("C#", "dim7", C)).toBe("♯i°7: passing diminished chord, leads up a half step to Dm");
  });
  it("chromatischer Mediant", () => {
    expect(de("Eb", "m", C)).toBe("♭iii: chromatischer Mediant, Terzverwandtschaft zur Tonika");
    expect(en("Eb", "m", C)).toBe("♭iii: chromatic mediant, third-related to the tonic");
  });
  it("chromatisch", () => {
    expect(de("F#", "maj", C)).toBe("♯IV: chromatisch, kein direkter Bezug zur Tonart");
    expect(en("F#", "maj", C)).toBe("♯IV: chromatic, no direct relation to the key");
  });
});
