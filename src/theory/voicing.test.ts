import { describe, expect, it } from "vitest";
import { makeChord } from "./chords";
import { voiceChord } from "./voicing";

describe("voiceChord", () => {
  it("setzt Dreiklänge eng", () => {
    expect(voiceChord(makeChord("C", "maj"))).toEqual([60, 64, 67]);
  });
  it("kehrt um", () => {
    expect(voiceChord(makeChord("C", "maj", { inversion: 1 }))).toEqual([64, 67, 72]);
    expect(voiceChord(makeChord("C", "maj7", { inversion: 3 }))).toEqual([71, 72, 76, 79]);
  });
  it("respektiert die Oktave", () => {
    expect(voiceChord(makeChord("C", "maj", { octave: 3 }))).toEqual([48, 52, 55]);
  });
  it("setzt Optionen oberhalb", () => {
    expect(voiceChord(makeChord("D", "m7", { extensions: ["9"] }))).toEqual([62, 65, 69, 72, 76]);
  });
  it("baut Drop-Voicings", () => {
    expect(voiceChord(makeChord("C", "maj7", { voicing: "drop2" }))).toEqual([55, 60, 64, 71]);
    expect(voiceChord(makeChord("C", "maj7", { voicing: "drop3" }))).toEqual([52, 60, 67, 71]);
  });
  it("baut Shell- und Rootless-Voicings", () => {
    expect(voiceChord(makeChord("C", "maj7", { voicing: "shell" }))).toEqual([60, 64, 71]);
    expect(voiceChord(makeChord("C", "maj7", { voicing: "rootlessA", extensions: ["9"] }))).toEqual([64, 67, 71, 74]);
    expect(voiceChord(makeChord("C", "maj7", { voicing: "rootlessB", extensions: ["9"] }))).toEqual([71, 74, 76, 79]);
  });
  it("baut Quart- und Spread-Voicings", () => {
    expect(voiceChord(makeChord("D", "m7", { voicing: "quartal" }))).toEqual([62, 69, 72, 77]);
    expect(voiceChord(makeChord("C", "maj7", { voicing: "spread" }))).toEqual([48, 67, 71, 76]);
  });
  it("setzt einen abweichenden Bass darunter", () => {
    expect(voiceChord(makeChord("C", "maj", { bass: "E" }))).toEqual([52, 60, 64, 67]);
    expect(voiceChord(makeChord("C", "maj", { inversion: 1, bass: "E" }))).toEqual([64, 67, 72]);
  });
  it("bevorzugt eigene Töne", () => {
    expect(voiceChord(makeChord("C", "maj", { customNotes: [67, 60, 64] }))).toEqual([60, 64, 67]);
  });
});

describe("voiceChord – Korrekturen", () => {
  it("setzt Rootless-Voicings bei Dreiklängen ohne Grundton", () => {
    const a = voiceChord(makeChord("C", "maj", { voicing: "rootlessA" }));
    const b = voiceChord(makeChord("C", "maj", { voicing: "rootlessB" }));
    expect(a.some((n) => n % 12 === 0)).toBe(false);
    expect(b.some((n) => n % 12 === 0)).toBe(false);
  });
  it("setzt Optionen über umgekehrte Akkordtöne", () => {
    expect(voiceChord(makeChord("C", "maj7", { extensions: ["9"], inversion: 3 }))).toEqual([71, 72, 76, 79, 86]);
  });
  it("erhält die Reihenfolge der Optionen", () => {
    const notes = voiceChord(makeChord("C", "7", { extensions: ["9", "13"], inversion: 3 }));
    const nine = notes.find((n) => n % 12 === 2)!;
    const thirteen = notes.find((n) => n % 12 === 9)!;
    expect(nine).toBeLessThan(thirteen);
  });
});
