import { describe, expect, it } from "vitest";
import { makeChord, melodyNoteFit, type MelodyFit } from "../../theory";
import { makeFmt } from "../fmt";
import { melodyFitText, melodyFrictionsText, melodyNoteName } from "./melodyFit";

const C = { tonic: "C", scale: "major" };
const de = makeFmt("de");
const en = makeFmt("en");

describe("melodyFitText", () => {
  it("Reibung: Note mit Oktave, Intervall, Akkordton im Halbtonabstand, Betonung (DE/EN)", () => {
    const fit = melodyNoteFit(65, makeChord("C", "maj"), { key: C, accent: "downbeat", beats: 1 });
    expect(melodyFitText(de, fit, 65, "C", C)).toBe("F4 über C: 11 reibt mit 3 (auf der Eins)");
    expect(melodyFitText(en, fit, 65, "C", C)).toBe("F4 over C: 11 rubs against 3 (on the downbeat)");
  });

  it("alle Arten haben einen Text, Vorzeichen als ♭/♯", () => {
    const fits: MelodyFit[] = [
      { kind: "chordTone", tone: "b3" },
      { kind: "tension", tone: "b9", altered: true },
      { kind: "passing", tone: "#11", motion: "neighbor" },
      { kind: "friction", tone: "b13", cause: "outOfScale", against: null, weight: "long" },
      { kind: "friction", tone: "9", cause: "noOption", against: null, weight: "strong" },
    ];
    for (const f of [de, en]) {
      for (const fit of fits) {
        const text = melodyFitText(f, fit, 61, "A7", C);
        expect(text).not.toMatch(/[{}]|undefined/);
        expect(text).toContain(fit.tone.replace("b", "♭").replace("#", "♯"));
      }
    }
  });

  it("Betonungsstufen im Text: schwere Zählzeit und lang (DE/EN)", () => {
    const strong = melodyNoteFit(65, makeChord("C", "maj"), { key: C, accent: "strong", beats: 2 });
    expect(melodyFitText(de, strong, 65, "C", C)).toBe("F4 über C: 11 reibt mit 3 (auf der schweren Zählzeit)");
    expect(melodyFitText(en, strong, 65, "C", C)).toBe("F4 over C: 11 rubs against 3 (on the strong beat)");
    const long = melodyNoteFit(65, makeChord("C", "maj"), { key: C, accent: "light", beats: 2 });
    expect(melodyFitText(de, long, 65, "C", C)).toBe("F4 über C: 11 reibt mit 3 (lang gehalten)");
  });

  it("Notenname in der Schreibweise der Tonart", () => {
    expect(melodyNoteName(70, { tonic: "F", scale: "major" })).toBe("B♭4");
    expect(melodyNoteName(66, { tonic: "G", scale: "major" })).toBe("F♯4");
  });

  it("Tooltip „≈“: Überschrift mit Anzahl, eine Zeile je Reibung", () => {
    const fit = melodyNoteFit(65, makeChord("C", "maj"), { key: C, accent: "downbeat", beats: 1 });
    expect(melodyFrictionsText(de, [{ ...fit, pitch: 65 }], "C", C)).toBe("Reibung mit der Melodie:\nF4 über C: 11 reibt mit 3 (auf der Eins)");
    expect(melodyFrictionsText(en, [{ ...fit, pitch: 65 }, { ...fit, pitch: 77 }], "C", C).split("\n")[0]).toBe("2 clashes with the melody:");
    expect(melodyFrictionsText(de, [], "C", C)).toBe("");
  });
});
