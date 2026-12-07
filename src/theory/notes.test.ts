import { describe, expect, it } from "vitest";
import { chroma, midiToName, pcDistance, pretty, semitones, simpleName, transpose } from "./notes";

describe("notes", () => {
  it("berechnet Chroma inkl. Enharmonik", () => {
    expect(chroma("C")).toBe(0);
    expect(chroma("Db")).toBe(1);
    expect(chroma("C#")).toBe(1);
    expect(() => chroma("X")).toThrow();
  });
  it("transponiert mit korrekter Schreibweise", () => {
    expect(transpose("C", "3M")).toBe("E");
    expect(transpose("Bb", "3M")).toBe("D");
    expect(transpose("F#", "7M")).toBe("E#");
  });
  it("liefert Halbtöne eines Intervalls", () => {
    expect(semitones("13m")).toBe(20);
    expect(semitones("11A")).toBe(18);
    expect(() => semitones("xx")).toThrow();
  });
  it("formatiert Vorzeichen", () => {
    expect(pretty("Bb")).toBe("B♭");
    expect(pretty("F#")).toBe("F♯");
    expect(pretty("B")).toBe("B");
  });
  it("benennt MIDI-Noten", () => {
    expect(midiToName(60)).toBe("C4");
    expect(midiToName(61)).toBe("Db4");
  });
  it("misst Abstand zwischen Tonklassen aufwärts", () => {
    expect(pcDistance("C", "G")).toBe(7);
    expect(pcDistance("G", "C")).toBe(5);
  });
  it("schreibt Grundtöne einfach: Doppelvorzeichen und leiterfremde F♭/C♭/E♯/B♯", () => {
    expect(simpleName("Ebb")).toBe("D");
    expect(simpleName("Bbb")).toBe("A");
    expect(simpleName("F##")).toBe("G");
    expect(simpleName("Cb")).toBe("B");
    expect(simpleName("Fb")).toBe("E");
    expect(simpleName("E#")).toBe("F");
    expect(simpleName("Db")).toBe("Db");
    expect(simpleName("F#")).toBe("F#");
    // leitereigene F♭/C♭/E♯/B♯ bleiben
    expect(simpleName("Cb", ["Gb", "Ab", "Bb", "Cb", "Db", "Eb", "F"])).toBe("Cb");
    expect(simpleName("Bbb", ["Bbb"])).toBe("A");
  });
});
