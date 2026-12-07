import { describe, expect, it } from "vitest";
import { KEY_TONICS, SCALES, canonicalTonic, getScale, hasMajorThird, normalizeKey, scaleNotes, scalePcs } from "./scales";

describe("scales", () => {
  it("baut C-Dur", () => {
    expect(scaleNotes({ tonic: "C", scale: "major" })).toEqual(["C", "D", "E", "F", "G", "A", "B"]);
  });
  it("buchstabiert Es-Moll korrekt", () => {
    expect(scaleNotes({ tonic: "Eb", scale: "minor" })).toEqual(["Eb", "F", "Gb", "Ab", "Bb", "Cb", "Db"]);
  });
  it("baut C-Alteriert", () => {
    expect(scaleNotes({ tonic: "C", scale: "altered" })).toEqual(["C", "Db", "Eb", "Fb", "Gb", "Ab", "Bb"]);
  });
  it("liefert Tonklassen", () => {
    expect([...scalePcs({ tonic: "C", scale: "hirajoshi" })]).toEqual([0, 2, 3, 7, 8]);
  });
  it("hat eindeutige IDs und gültige Intervalle", () => {
    const ids = SCALES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCALES) expect(() => scaleNotes({ tonic: "C", scale: s.id })).not.toThrow();
  });
  it("erkennt Durterz", () => {
    expect(hasMajorThird("lydian")).toBe(true);
    expect(hasMajorThird("dorian")).toBe(false);
  });
  it("wirft bei unbekannter Skala", () => {
    expect(() => getScale("nope")).toThrow();
  });
});

describe("normalizeKey", () => {
  it("wählt die Schreibweise ohne Doppelvorzeichen", () => {
    expect(normalizeKey({ tonic: "D#", scale: "major" })).toEqual({ tonic: "Eb", scale: "major" });
    expect(normalizeKey({ tonic: "G#", scale: "major" })).toEqual({ tonic: "Ab", scale: "major" });
    expect(normalizeKey({ tonic: "G#", scale: "mixolydian" })).toEqual({ tonic: "G#", scale: "mixolydian" });
    expect(normalizeKey({ tonic: "A#", scale: "major" })).toEqual({ tonic: "Bb", scale: "major" });
    expect(normalizeKey({ tonic: "Db", scale: "minor" })).toEqual({ tonic: "C#", scale: "minor" });
    expect(normalizeKey({ tonic: "Gb", scale: "minor" })).toEqual({ tonic: "F#", scale: "minor" });
  });
  it("lässt Tonarten ohne Doppelvorzeichen unverändert", () => {
    expect(normalizeKey({ tonic: "D#", scale: "minor" })).toEqual({ tonic: "D#", scale: "minor" });
    expect(normalizeKey({ tonic: "G#", scale: "minor" })).toEqual({ tonic: "G#", scale: "minor" });
    expect(normalizeKey({ tonic: "Db", scale: "major" })).toEqual({ tonic: "Db", scale: "major" });
    expect(normalizeKey({ tonic: "C", scale: "major" })).toEqual({ tonic: "C", scale: "major" });
    expect(normalizeKey({ tonic: "F#", scale: "major" })).toEqual({ tonic: "F#", scale: "major" });
  });
  it("erzeugt für alle Grundtöne der Kopfleiste in Dur und Moll keine Doppelvorzeichen", () => {
    for (const tonic of ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "Bb", "B"]) {
      for (const scale of ["major", "minor", "dorian", "lydian", "mixolydian"]) {
        const notes = scaleNotes(normalizeKey({ tonic, scale }));
        expect(notes.filter((n) => /##|bb/.test(n)), `${tonic} ${scale}`).toEqual([]);
      }
    }
  });
});

describe("canonicalTonic", () => {
  it("Tonika-Liste der App bleibt unverändert", () => {
    for (const t of KEY_TONICS) expect(canonicalTonic(t)).toBe(t);
  });
  it("kanonisiert Kleinschreibung, Doppelvorzeichen und F♭/C♭/E♯/B♯", () => {
    expect(canonicalTonic("c")).toBe("C");
    expect(canonicalTonic("c#")).toBe("C#");
    expect(canonicalTonic("Fbb")).toBe("Eb");
    expect(canonicalTonic("B##")).toBe("C#");
    expect(canonicalTonic("Cb")).toBe("B");
    expect(canonicalTonic("E#")).toBe("F");
  });
  it("keine Tonhöhe ohne Oktave → null", () => {
    for (const t of ["H", "", "C4", "X#", "C###", "Cbbb"]) expect(canonicalTonic(t)).toBeNull();
  });
});
