import { describe, expect, it } from "vitest";
import { chordSymbol } from "./chords";
import { diatonicChords } from "./diatonic";

const names = (tonic: string, scale: string, sevenths: boolean) =>
  diatonicChords({ tonic, scale }, sevenths).map(chordSymbol);

describe("diatonicChords", () => {
  it("baut Dur-Dreiklänge", () => {
    expect(names("C", "major", false)).toEqual(["C", "Dm", "Em", "F", "G", "Am", "B°"]);
  });
  it("baut Dur-Vierklänge", () => {
    expect(names("C", "major", true)).toEqual(["Cmaj7", "Dm7", "Em7", "Fmaj7", "G7", "Am7", "Bm7♭5"]);
  });
  it("baut harmonisch Moll", () => {
    expect(names("A", "harmonicMinor", true)).toEqual(["Am(maj7)", "Bm7♭5", "Cmaj7♯5", "Dm7", "E7", "Fmaj7", "G♯°7"]);
  });
  it("buchstabiert in B-Tonarten", () => {
    expect(names("Eb", "major", false)).toEqual(["E♭", "Fm", "Gm", "A♭", "B♭", "Cm", "D°"]);
  });
  it("findet Akkorde in nicht-heptatonischen Skalen", () => {
    expect(names("C", "hirajoshi", false)).toEqual(["Cm", "Gsus4", "A♭"]);
    expect(names("C", "wholeTone", true)[0]).toBe("C7♯5");
  });
});

describe("diatonicChords – Cache", () => {
  it("liefert gleiche, aber neue Objekte", () => {
    const a = diatonicChords({ tonic: "C", scale: "major" }, true);
    const b = diatonicChords({ tonic: "C", scale: "major" }, true);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(a[0].extensions).not.toBe(b[0].extensions);
  });
});
