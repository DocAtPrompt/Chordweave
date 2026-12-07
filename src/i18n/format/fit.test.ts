import { describe, expect, it } from "vitest";
import { fitAgainst, type FitReason } from "../../input/fit";
import { makeChord, type Chord } from "../../theory/chords";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { fitText } from "./fit";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ch = (root: string, q: Chord["quality"], extra: Partial<Chord> = {}) => makeChord(root, q, extra);
const de = (r: FitReason) => fitText(makeFmt("de"), r);
const en = (r: FitReason) => fitText(makeFmt("en"), r);
const fit = (pcs: number[], running: Chord, key: Key = C, played?: Chord) => fitAgainst(pcs, running, key, played).reason;

describe("fitText", () => {
  it("grün und gelb auf Deutsch", () => {
    expect(de({ kind: "same" })).toBe("passt genau");
    expect(de({ kind: "core" })).toBe("passt (ohne Quinte)");
    expect(de({ kind: "chordTones" })).toBe("Akkordtöne");
    expect(de(fit([9, 0, 4, 7], ch("C", "maj7"), C, ch("A", "m7")))).toBe("Am7 vertritt Cmaj7 (Tonika)");
  });

  it("Optionen sprachneutral", () => {
    expect(de(fit([0, 4, 7, 11], ch("C", "maj"), C, ch("C", "maj7")))).toBe("+maj7");
    expect(de(fit([7, 11, 2, 5], ch("G", "maj")))).toBe("+7");
    expect(de(fit([0, 4, 7, 11, 2], ch("C", "maj")))).toBe("+maj7 +9");
    expect(de(fit([0, 4, 7, 2], ch("C", "maj")))).toBe("+9");
    expect(de(fit([2, 5, 9, 0, 4, 7], ch("D", "m7")))).toBe("+9 +11");
    expect(de(fit([5, 9, 0, 4, 11], ch("F", "maj7")))).toBe("+♯11");
    expect(de(fit([4, 8, 11, 2, 5], ch("E", "7"), Am))).toBe("+♭9");
    expect(en(fit([0, 4, 7, 11, 2], ch("C", "maj")))).toBe("+maj7 +9");
  });

  it("reibende Töne mit Plural", () => {
    expect(de(fit([0, 4, 7, 6], ch("C", "maj")))).toBe("reibt: G♭");
    expect(de(fit([0, 4, 7, 6], ch("C", "maj7"), C, ch("C", "maj", { extensions: ["#11"] })))).toBe("reibt: F♯");
    expect(de(fit([1, 3, 0], ch("C", "maj")))).toBe("reiben: D♭, E♭");
    expect(en({ kind: "clash", notes: ["Gb"] })).toBe("clashes: G♭");
    expect(en({ kind: "clash", notes: ["Db", "Eb"] })).toBe("clash: D♭, E♭");
  });

  it("Englisch", () => {
    expect(en({ kind: "same" })).toBe("exact match");
    expect(en({ kind: "core" })).toBe("match (without fifth)");
    expect(en({ kind: "chordTones" })).toBe("chord tones");
    expect(en({ kind: "substitute", played: "Am7", running: "Cmaj7", func: "T" })).toBe("Am7 substitutes for Cmaj7 (Tonic)");
  });
});
