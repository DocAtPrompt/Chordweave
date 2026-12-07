import { describe, expect, it } from "vitest";
import { chordSymbol } from "./chords";
import { diatonicChords } from "./diatonic";
import { chroma } from "./notes";
import { formatRoman, parseRoman, parseRomanSpelled } from "./roman";
import type { Key } from "./scales";

const C: Key = { tonic: "C", scale: "major" };
const sym = (text: string, key: Key = C) => {
  const c = parseRoman(text, key);
  return c ? chordSymbol(c) : null;
};

describe("parseRoman", () => {
  it("liest Dreiklänge über Groß-/Kleinschreibung", () => {
    expect(["I", "ii", "iii", "IV", "V", "vi", "vii°"].map((r) => sym(r))).toEqual(["C", "Dm", "Em", "F", "G", "Am", "B°"]);
  });
  it("liest Septakkorde und Suffixe", () => {
    expect(["Imaj7", "ii7", "V7", "viiø7", "vii°7", "i(maj7)", "IV6", "ii6", "Vsus4", "V7sus4", "III+", "♭III+maj7", "V+7"].map((r) => sym(r)))
      .toEqual(["Cmaj7", "Dm7", "G7", "Bm7♭5", "B°7", "Cm(maj7)", "F6", "Dm6", "Gsus4", "G7sus4", "E+", "E♭maj7♯5", "G7♯5"]);
  });
  it("liest Optionen", () => {
    expect(["V13", "Imaj9", "vi9", "ii11", "V7b9", "V7#11", "V13b9"].map((r) => sym(r)))
      .toEqual(["G13", "Cmaj9", "Am9", "Dm11", "G7♭9", "G7♯11", "G13♭9"]);
  });
  it("bezieht Stufen auf die Dur-Tonleiter der Tonika", () => {
    expect(["♭III", "♭VI", "♭VII7", "bII", "#iv°7", "♯i°7"].map((r) => sym(r))).toEqual(["E♭", "A♭", "B♭7", "D♭", "F♯°7", "C♯°7"]);
    expect(sym("♭III", { tonic: "A", scale: "minor" })).toBe("C");
  });
  it("liest Zwischenakkorde, Neapolitaner und Tritonus-Substitute", () => {
    expect(["V7/ii", "V/V", "ii7/V", "V7/V/V", "N", "subV7", "subV7/V"].map((r) => sym(r)))
      .toEqual(["A7", "D", "Am7", "A7", "D♭", "D♭7", "A♭7"]);
  });
  it("schreibt Grundtöne passend zur Tonart", () => {
    const E: Key = { tonic: "E", scale: "major" };
    expect(["♭VI", "iii", "vii°"].map((r) => sym(r, E))).toEqual(["C", "G♯m", "D♯°"]);
    expect(sym("♭II", { tonic: "F", scale: "major" })).toBe("G♭");
    expect(sym("IV", { tonic: "F#", scale: "major" })).toBe("B");
    expect(sym("vii°", { tonic: "C#", scale: "major" })).toBe("B♯°");
  });
  it("vereinfacht Doppelvorzeichen", () => {
    expect(sym("♭VI", { tonic: "Db", scale: "major" })).toBe("A");
    expect(sym("♯V", { tonic: "F#", scale: "major" })).toBe("D");
  });
  it("gibt bei ungültiger Eingabe null zurück", () => {
    for (const bad of ["", "X", "IIII", "Iv", "ivsus4", "V7x", "/ii", "V/", "i+", "iv(add9)"]) {
      expect(parseRoman(bad, C), bad).toBeNull();
    }
  });
});

describe("formatRoman", () => {
  it("ist für leitereigene Akkorde umkehrbar", () => {
    const tonics = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];
    for (const tonic of tonics) {
      for (const scale of ["major", "minor"]) {
        const key = { tonic, scale };
        for (const sevenths of [false, true]) {
          for (const c of diatonicChords(key, sevenths)) {
            const back = parseRoman(formatRoman(c, key), key);
            expect(back, `${chordSymbol(c)} in ${tonic} ${scale}`).not.toBeNull();
            expect(chroma(back!.root)).toBe(chroma(c.root));
            expect(back!.quality).toBe(c.quality);
          }
        }
      }
    }
  });
});

describe("parseRomanSpelled", () => {
  it("schreibt leiterfremde F♭/C♭/E♯/B♯ einfach, leitereigene bleiben", () => {
    expect(chordSymbol(parseRomanSpelled("♭III7", { tonic: "Db", scale: "major" })!)).toBe("E7");
    expect(chordSymbol(parseRomanSpelled("IV", { tonic: "Gb", scale: "major" })!)).toBe("C♭");
    expect(chordSymbol(parseRomanSpelled("vii°", { tonic: "C#", scale: "major" })!)).toBe("B♯°");
    expect(parseRomanSpelled("X", C)).toBeNull();
  });
});
