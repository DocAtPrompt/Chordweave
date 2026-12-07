import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import { melodyNoteName, tonalSpelling } from "./melodySpelling";

const key = (tonic: string, scale = "major"): Key => ({ tonic, scale }) as Key;
/** Namen der Tonklassen (MIDI 60 + pc) ohne Akkord und ohne nächste Note. */
const plain = (k: Key, pcs: number[]) => pcs.map((pc) => melodyNoteName(60 + pc, { key: k }));

describe("melodyNoteName – Tonart-Regel für leiterfremde Töne", () => {
  it("Dur: ♯1, ♭3, ♯4, ♭6, ♭7 (C, F, E♭, A, F♯)", () => {
    expect(plain(key("C"), [1, 3, 6, 8, 10])).toEqual(["C#", "Eb", "F#", "Ab", "Bb"]);
    expect(plain(key("F"), [6, 8, 11, 1, 3])).toEqual(["F#", "Ab", "B", "Db", "Eb"]);
    expect(plain(key("Eb"), [4, 6, 9, 11, 1])).toEqual(["E", "Gb", "A", "Cb", "Db"]);
    expect(plain(key("A"), [10, 0, 3, 5, 7])).toEqual(["A#", "C", "D#", "F", "G"]);
    // F♯-Dur: ♯1 wäre F𝄪 → G (enharmonisch einfach)
    expect(plain(key("F#"), [7, 9, 0, 2, 4])).toEqual(["G", "A", "B#", "D", "E"]);
  });

  it("Moll: ♭2, ♯3, ♯4, ♯6, ♯7 (A-Moll, C-Moll, F♯-Moll)", () => {
    expect(plain(key("A", "minor"), [10, 1, 3, 6, 8])).toEqual(["Bb", "C#", "D#", "F#", "G#"]);
    expect(plain(key("C", "minor"), [1, 4, 6, 9, 11])).toEqual(["Db", "E", "F#", "A", "B"]);
    expect(plain(key("F#", "minor"), [7, 10, 0, 3, 5])).toEqual(["G", "A#", "B#", "D#", "E#"]);
  });

  it("andere Skalen: große Terz → Dur-Regel, sonst Moll-Regel", () => {
    // G-Mixolydisch: F♯ ist leiterfremd → ♮7 (wie Dur)
    expect(tonalSpelling(6, key("G", "mixolydian"))).toBe("F#");
    // D-Dorisch: C♯ = ♯7, E♭ = ♭2
    expect(tonalSpelling(1, key("D", "dorian"))).toBe("C#");
    expect(tonalSpelling(3, key("D", "dorian"))).toBe("Eb");
  });

  it("leitereigene Töne nach der Tonart (E♯ in F♯-Dur, B♭ in F-Dur), keine Doppelvorzeichen", () => {
    expect(melodyNoteName(65, { key: key("F#") })).toBe("E#");
    expect(melodyNoteName(70, { key: key("F") })).toBe("Bb");
    for (const tonic of ["C", "G", "D", "A", "E", "B", "F#", "C#", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"]) {
      for (const scale of ["major", "minor"]) {
        for (let pc = 0; pc < 12; pc++) {
          const name = melodyNoteName(60 + pc, { key: key(tonic, scale) });
          expect(name, `${tonic} ${scale} ${pc}`).not.toMatch(/##|bb/);
        }
      }
    }
  });
});

describe("melodyNoteName – Fortschreitung und Akkordtöne", () => {
  const C = key("C");
  const step = (k: Key, a: number, b: number) => melodyNoteName(a, { key: k }, { pitch: b, key: k });

  it("halbtonweise aufwärts ♯ vom Stammton darunter, abwärts ♭ vom Stammton darüber (C-Dur)", () => {
    expect([step(C, 66, 67), step(C, 66, 65)]).toEqual(["F#", "Gb"]);
    expect([step(C, 61, 62), step(C, 61, 60)]).toEqual(["C#", "Db"]);
    expect([step(C, 68, 69), step(C, 68, 67)]).toEqual(["G#", "Ab"]);
    expect([step(C, 70, 71), step(C, 70, 69)]).toEqual(["A#", "Bb"]);
    expect([step(C, 63, 64), step(C, 63, 62)]).toEqual(["D#", "Eb"]);
    // kein Halbtonschritt: Tonart-Regel
    expect(step(C, 66, 69)).toBe("F#");
    expect(step(C, 61, 64)).toBe("C#");
  });

  it("F-, E♭-, A♭-Dur und Moll", () => {
    expect([step(key("F"), 66, 67), step(key("F"), 66, 65)]).toEqual(["F#", "Gb"]);
    // E♭-Dur: E♮ aufwärts zu F und abwärts zu E♭ bleibt E (nicht F♭); C♭ abwärts zu B♭ (♭6) bleibt C♭
    expect([step(key("Eb"), 64, 65), step(key("Eb"), 64, 63)]).toEqual(["E", "E"]);
    expect([step(key("Eb"), 71, 70), step(key("Eb"), 71, 72)]).toEqual(["Cb", "B"]);
    // G-Dur: F♮ aufwärts zu F♯ bleibt F (nicht E♯)
    expect(step(key("G"), 65, 66)).toBe("F");
    // A♭-Dur: A abwärts zu A♭ wäre B𝄫 → A
    expect([step(key("Ab"), 69, 68), step(key("Ab"), 69, 70)]).toEqual(["A", "A"]);
    expect([step(key("A", "minor"), 70, 69), step(key("A", "minor"), 68, 69)]).toEqual(["Bb", "G#"]);
    expect(step(key("F#", "minor"), 72, 73)).toBe("B#");
  });

  it("Stammton nach der Schreibweise der nächsten Note (Akkordton dort)", () => {
    // in C: Halbton aufwärts zu E (Akkordton von C) → D♯
    expect(melodyNoteName(63, { key: C }, { pitch: 64, key: C, chord: makeChord("C", "maj") })).toBe("D#");
    // in C über C: Halbton aufwärts zu A (Akkordton von F, dort klingend) → G♯
    expect(melodyNoteName(68, { key: C, chord: makeChord("C", "maj") }, { pitch: 69, key: C, chord: makeChord("F", "maj") })).toBe("G#");
  });

  it("Akkordtöne nach dem Akkord, auch gegen die Fortschreitung (G♯ über E7 abwärts zu G)", () => {
    const E7 = makeChord("E", "7");
    expect(melodyNoteName(68, { key: C, chord: E7 }, { pitch: 67, key: C })).toBe("G#");
    expect(melodyNoteName(68, { key: key("A", "minor"), chord: E7 })).toBe("G#");
    expect(melodyNoteName(70, { key: C, chord: makeChord("C", "7") }, { pitch: 71, key: C })).toBe("Bb");
  });
});
