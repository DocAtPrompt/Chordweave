import { describe, expect, it } from "vitest";
import { chordSymbol } from "./chords";
import { buildCircle, circleKey } from "./circle";

const C = { tonic: "C", scale: "major" };

describe("buildCircle", () => {
  it("hat 36 Felder in Quintenfolge", () => {
    const f = buildCircle(C, false);
    expect(f).toHaveLength(36);
    expect(f.filter((x) => x.ring === "major").map((x) => chordSymbol(x.chord)))
      .toEqual(["C", "G", "D", "A", "E", "B", "F♯", "D♭", "A♭", "E♭", "B♭", "F"]);
    expect(f.filter((x) => x.ring === "minor").map((x) => chordSymbol(x.chord)))
      .toEqual(["Am", "Em", "Bm", "F♯m", "C♯m", "G♯m", "D♯m", "B♭m", "Fm", "Cm", "Gm", "Dm"]);
    expect(f.filter((x) => x.ring === "dim").map((x) => chordSymbol(x.chord)).slice(0, 3)).toEqual(["B°", "F♯°", "C♯°"]);
  });
  it("nutzt mit Vierklängen maj7, m7 und m7♭5", () => {
    const f = buildCircle(C, true);
    expect(chordSymbol(f[0].chord)).toBe("Cmaj7");
    expect(chordSymbol(f[12].chord)).toBe("Am7");
    expect(chordSymbol(f[24].chord)).toBe("Bm7♭5");
  });
  it("markiert leitereigene Felder mit Funktion", () => {
    const diatonic = buildCircle(C, false).filter((x) => x.analysis.category === "diatonic");
    expect(diatonic.map((x) => `${chordSymbol(x.chord)}:${x.func}`).sort())
      .toEqual(["Am:T", "B°:D", "C:T", "Dm:S", "Em:T", "F:S", "G:D"]);
  });
  it("folgt der Tonart", () => {
    const f = buildCircle({ tonic: "A", scale: "minor" }, false);
    expect(f.find((x) => chordSymbol(x.chord) === "G")!.func).toBe("D");
    expect(f.find((x) => chordSymbol(x.chord) === "A♭")!.func).toBeNull();
  });
});

describe("circleKey", () => {
  it("liefert Dur- bzw. Molltonart, für verminderte Felder keine", () => {
    const f = buildCircle(C, false);
    expect(circleKey(f[6])).toEqual({ tonic: "F#", scale: "major" });
    expect(circleKey(f[18])).toEqual({ tonic: "D#", scale: "minor" });
    expect(circleKey(f[24])).toBeNull();
  });
});
