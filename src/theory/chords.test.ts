import { describe, expect, it } from "vitest";
import { chordKey, chordNoteNames, chordSymbol, makeChord, type Extension, type Quality } from "./chords";

describe("chordSymbol", () => {
  it("schreibt Grundformen", () => {
    expect(chordSymbol(makeChord("C", "maj"))).toBe("C");
    expect(chordSymbol(makeChord("A", "m"))).toBe("Am");
    expect(chordSymbol(makeChord("B", "m7b5"))).toBe("Bm7♭5");
  });
  it("fasst natürliche Optionen zusammen", () => {
    expect(chordSymbol(makeChord("D", "m7", { extensions: ["9"] }))).toBe("Dm9");
    expect(chordSymbol(makeChord("C", "maj7", { extensions: ["9", "13"] }))).toBe("Cmaj13");
    expect(chordSymbol(makeChord("Db", "7", { extensions: ["#11", "9"] }))).toBe("D♭9♯11");
  });
  it("hängt Alterationen an", () => {
    expect(chordSymbol(makeChord("A", "7", { extensions: ["b13"] }))).toBe("A7♭13");
  });
  it("nutzt add bei Dreiklängen", () => {
    expect(chordSymbol(makeChord("C", "maj", { extensions: ["9"] }))).toBe("C(add9)");
  });
  it("schreibt Slash-Akkorde", () => {
    expect(chordSymbol(makeChord("C", "maj7", { bass: "E" }))).toBe("Cmaj7/E");
  });
});

describe("chordNoteNames", () => {
  it("buchstabiert Akkordtöne", () => {
    expect(chordNoteNames(makeChord("D", "m7", { extensions: ["9"] }))).toEqual(["D", "F", "A", "C", "E"]);
    expect(chordNoteNames(makeChord("Eb", "7", { extensions: ["b9"] }))).toEqual(["Eb", "G", "Bb", "Db", "Fb"]);
  });
});

describe("chordSymbol – erweiterte Qualitäten", () => {
  const sym = (q: Quality, extensions: Extension[]) => chordSymbol(makeChord("C", q, { extensions }));
  it("fasst sus, halbvermindert und übermäßig zusammen", () => {
    expect(sym("7sus4", ["9"])).toBe("C9sus4");
    expect(sym("m7b5", ["9"])).toBe("Cm9♭5");
    expect(sym("7#5", ["9"])).toBe("C9♯5");
    expect(sym("maj7#5", ["9"])).toBe("Cmaj9♯5");
  });
  it("schreibt 6/9", () => {
    expect(sym("6", ["9"])).toBe("C6/9");
    expect(sym("m6", ["9"])).toBe("Cm6/9");
  });
  it("klammert Optionen bei verminderten Vierklängen", () => {
    expect(sym("dim7", ["9"])).toBe("C°7(9)");
    expect(sym("dim7", ["9", "b13"])).toBe("C°7(9,♭13)");
  });
  it("trennt add-Optionen mit Komma", () => {
    expect(sym("maj", ["9", "#11"])).toBe("C(add9,♯11)");
    expect(sym("m", ["9"])).toBe("Cm(add9)");
  });
});

describe("chordKey", () => {
  it("Grundton | Qualität | sortierte Optionen | Bass", () => {
    expect(chordKey(makeChord("C", "7", { extensions: ["13", "9"] }))).toBe("C|7|9,13|");
    expect(chordKey(makeChord("C", "maj", { bass: "G" }))).toBe("C|maj||G");
  });

  it("C13 mit und ohne 9 sind verschieden, obwohl das Symbol gleich ist", () => {
    const with9 = makeChord("C", "7", { extensions: ["9", "13"] });
    const without9 = makeChord("C", "7", { extensions: ["13"] });
    expect(chordSymbol(with9)).toBe(chordSymbol(without9));
    expect(chordKey(with9)).not.toBe(chordKey(without9));
  });

  it("Schreibweise zählt, Voicing/Lage/Umkehrung nicht", () => {
    expect(chordKey(makeChord("C#", "m"))).not.toBe(chordKey(makeChord("Db", "m")));
    expect(chordKey(makeChord("C", "maj7", { voicing: "drop2", octave: 3, inversion: 2 }))).toBe(chordKey(makeChord("C", "maj7")));
  });
});
