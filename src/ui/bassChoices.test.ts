import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { bassChoices } from "./voiceDialogs";

// Bass-Knöpfe im Inspektor: Tonname groß in der Schreibweise des Akkords, darunter die Umkehrung; je Akkordton des
// Grundakkords (Optionen zählen nicht).
const notes = (c: Parameters<typeof bassChoices>[0]) => bassChoices(c).map((b) => b.note);

describe("Bass-Knöpfe", () => {
  it("Dreiklang: drei Knöpfe Grund · 1. · 2.", () => {
    expect(bassChoices(makeChord("C", "maj"))).toEqual([
      { inversion: 0, id: "root", note: "C" },
      { inversion: 1, id: "first", note: "E" },
      { inversion: 2, id: "second", note: "G" },
    ]);
  });

  it("Septakkord: vier Knöpfe, auch 3.", () => {
    expect(notes(makeChord("G", "7"))).toEqual(["G", "B", "D", "F"]);
    expect(bassChoices(makeChord("G", "7")).map((b) => b.id)).toEqual(["root", "first", "second", "third"]);
  });

  it("Schreibweise des Akkords mit ♭ und ♯", () => {
    expect(notes(makeChord("Eb", "maj7"))).toEqual(["E♭", "G", "B♭", "D"]);
    expect(notes(makeChord("F#", "m"))).toEqual(["F♯", "A", "C♯"]);
    expect(notes(makeChord("B", "dim7"))).toEqual(["B", "D", "F", "A♭"]);
    expect(notes(makeChord("C#", "m7b5"))).toEqual(["C♯", "E", "G", "B"]);
    expect(notes(makeChord("Bb", "sus4"))).toEqual(["B♭", "E♭", "F"]);
  });

  it("Optionen und Slash-Bass ändern die Knöpfe nicht", () => {
    expect(notes(makeChord("C", "7", { extensions: ["9", "13"] }))).toEqual(["C", "E", "G", "B♭"]);
    expect(notes(makeChord("C", "maj", { bass: "D" }))).toEqual(["C", "E", "G"]);
  });
});
