import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { playedMatches } from "./played";

describe("playedMatches", () => {
  const list = [makeChord("C", "maj7"), makeChord("A", "m7"), makeChord("C", "7"), makeChord("B", "m7b5")];
  const diatonic = (i: number) => i !== 2;

  it("markiert gleiche Qualität, auch enharmonisch", () => {
    expect([...playedMatches(list, makeChord("C", "maj7"), diatonic)]).toEqual([0]);
    expect([...playedMatches([makeChord("Db", "maj")], makeChord("C#", "maj"))]).toEqual([0]);
  });

  it("markiert sonst genau einen Chip, dessen Kern den gespielten enthält oder in ihm liegt – leitereigen zuerst", () => {
    // C: Cmaj7 und C7 enthalten C-E-G → nur der leitereigene
    expect([...playedMatches(list, makeChord("C", "maj"), diatonic)]).toEqual([0]);
    expect([...playedMatches([makeChord("C", "7"), makeChord("C", "maj7")], makeChord("C", "maj"), (i) => i === 1)]).toEqual([1]);
    // Dm7 gespielt, Dreiklang-Palette: Dm liegt im gespielten Kern
    expect([...playedMatches([makeChord("D", "m")], makeChord("D", "m7"))]).toEqual([0]);
    expect([...playedMatches(list, makeChord("B", "dim"), diatonic)]).toEqual([3]);
  });

  it("markiert keinen Akkord mit fremdem Kern (C6 ist weder Cmaj7 noch C7)", () => {
    expect([...playedMatches(list, makeChord("C", "6"), diatonic)]).toEqual([]);
    expect([...playedMatches(list, makeChord("C", "maj", { extensions: ["9"] }), diatonic)]).toEqual([0]);
    expect([...playedMatches(list, makeChord("D", "m"), diatonic)]).toEqual([]);
    expect([...playedMatches(list, null)]).toEqual([]);
  });
});
