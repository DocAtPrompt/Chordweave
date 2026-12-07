import { describe, expect, it } from "vitest";
import { advance, back, defaultCursor, dottedAllowed, snapCursor, startSteps, stepBeats, topNote } from "./stepEntry";
import { routeMidi } from "./melodyRoute";

const note = (start: number, beats: number, pitch = 60) => ({ start, beats, pitch, velocity: 100 });

describe("Schritt-Eingabe: Längen", () => {
  it("16tel bis Ganze, punktiert × 1½", () => {
    expect(stepBeats("sixteenth", false)).toBe(0.25);
    expect(stepBeats("eighth", false)).toBe(0.5);
    expect(stepBeats("quarter", false)).toBe(1);
    expect(stepBeats("half", true)).toBe(3);
    expect(stepBeats("whole", true)).toBe(6);
    expect(stepBeats("eighth", true)).toBe(0.75);
  });

  it("punktierte 16tel (0,375) liegt nicht im 16tel-Raster: „punktiert“ wirkt dort nicht", () => {
    // vorher wurde daraus ein Achtel – der Schalter täuschte eine punktierte 16tel vor
    expect(stepBeats("sixteenth", true)).toBe(0.25);
    expect(dottedAllowed("sixteenth")).toBe(false);
    expect(["eighth", "quarter", "half", "whole"].every((l) => dottedAllowed(l as "eighth"))).toBe(true);
  });
});

describe("Schritt-Eingabe: Marke", () => {
  it("Vorgabe: Anfang der Auswahl, sonst Ende der Melodie, sonst 0", () => {
    expect(defaultCursor([], null)).toBe(0);
    expect(defaultCursor([note(0, 1), note(2, 1.5)], null)).toBe(3.5);
    expect(defaultCursor([note(0, 1)], 8)).toBe(8);
  });

  it("Marke aufs Raster abgerundet, nie negativ", () => {
    expect(snapCursor(2.6)).toBe(2.5);
    expect(snapCursor(-1)).toBe(0);
    expect(snapCursor(Number.NaN)).toBe(0);
  });

  it("Note und Pause rücken die Marke weiter; jeder Schritt merkt, ob er einen Verlaufsschritt angelegt hat", () => {
    let s = startSteps(4, 10);
    s = advance(s, 1, false, 10, 11);
    s = advance(s, 0.5, true, 11, 11); // Pause über leerer Stelle: kein Verlaufsschritt
    expect(s).toEqual({
      cursor: 5.5,
      steps: [{ start: 4, beats: 1, rest: false, undo: true }, { start: 5, beats: 0.5, rest: true, undo: false }],
      revision: 11,
    });
  });

  it("Rückschritt: der letzte eigene Schritt wird per Rückgängig zurückgenommen (auch angelegte N.C.-Plätze)", () => {
    const s = advance(advance(startSteps(0, 1), 1, false, 1, 2), 1, true, 2, 3);
    let r = back(s, 3);
    expect(r).toEqual({ state: { cursor: 1, steps: [{ start: 0, beats: 1, rest: false, undo: true }], revision: 3 }, undo: true });
    // nach dem Rückgängig setzt der Aufrufer die neue Revision
    r = back({ ...r.state, revision: 4 }, 4);
    expect(r).toEqual({ state: { cursor: 0, steps: [], revision: 4 }, undo: true });
    // ein Schritt ohne Verlaufsschritt: nur die Marke zurück
    expect(back(advance(startSteps(2, 5), 0.5, true, 5, 5), 5)).toEqual({ state: { cursor: 2, steps: [], revision: 5 }, undo: false });
  });

  it("nach fremden Änderungen (⌘Z, Laden, andere Aktion) löscht der Rückschritt nichts, nur die Marke geht zurück", () => {
    const s = advance(startSteps(0, 1), 1, false, 1, 2);
    // Verlaufsrevision inzwischen 3 (z. B. ⌘Z): die gemerkten Schritte gelten nicht mehr
    expect(back(s, 3)).toEqual({ state: { cursor: 0.75, steps: [], revision: 3 }, undo: false });
    // ohne gesetzte Schritte: Marke einen Rasterschritt zurück, nie unter 0
    expect(back(startSteps(2, 0), 0)).toEqual({ state: { cursor: 1.75, steps: [], revision: 0 }, undo: false });
    expect(back(startSteps(0, 0), 0).state.cursor).toBe(0);
  });

  it("mehrere Tasten: der oberste Ton", () => {
    expect(topNote([{ pitch: 60 }, { pitch: 67 }, { pitch: 64 }])).toEqual({ pitch: 67 });
    expect(topNote([])).toBeNull();
  });
});

describe("MIDI-Weg während der Melodie-Eingabe", () => {
  const base = { melody: false, thru: true, echo: false, chordChannel: 1, melodyChannel: 2 };

  it("ohne Melodie-Eingabe: Thru auf dem Akkord-Kanal, Noten in die Erkennung", () => {
    expect(routeMidi("noteOn", base)).toEqual({ thru: 1, notes: "tracker" });
  });

  it("Melodie-Eingabe: Thru auf dem Melodie-Kanal, Noten in die Melodie", () => {
    expect(routeMidi("noteOn", { ...base, melody: true })).toEqual({ thru: 2, notes: "melody" });
    expect(routeMidi("noteOff", { ...base, melody: true })).toEqual({ thru: 2, notes: "melody" });
    // Pedal & Co. ebenfalls auf den Melodie-Kanal, keine Note
    expect(routeMidi("cc", { ...base, melody: true })).toEqual({ thru: 2, notes: null });
  });

  it("Thru aus bzw. Echo-Eingang: kein Thru, Noten gehen trotzdem ihren Weg", () => {
    expect(routeMidi("noteOn", { ...base, melody: true, thru: false })).toEqual({ thru: null, notes: "melody" });
    expect(routeMidi("noteOn", { ...base, echo: true })).toEqual({ thru: null, notes: "tracker" });
  });
});
