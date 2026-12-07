import { describe, expect, it } from "vitest";
import { makeChord } from "../../theory/chords";
import { modulationRoutes, type RouteKind } from "../../theory/modulate";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { modulationText } from "./modulate";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const de = makeFmt("de");
const en = makeFmt("en");
const reason = (from: Key, to: Key, kind: RouteKind, ref = null as ReturnType<typeof makeChord> | null) =>
  modulationRoutes(ref, from, to, true).find((r) => r.kind === kind)!.reason;

describe("modulationText", () => {
  it("Pivot", () => {
    expect(modulationText(de, reason(C, G, "pivot"))).toBe("Em7 ist iii7 in C Dur und vi7 in G Dur (Pivot)");
    expect(modulationText(de, reason({ tonic: "Eb", scale: "major" }, { tonic: "Ab", scale: "major" }, "pivot"))).toBe(
      "Fm7 ist ii7 in E♭ Dur und vi7 in A♭ Dur (Pivot)",
    );
    expect(modulationText(en, reason(C, G, "pivot"))).toBe("Em7 is iii7 in C major and vi7 in G major (pivot)");
  });

  it("Dominante und ii–V", () => {
    expect(modulationText(de, reason(C, G, "dominant"))).toBe("D7 ist die Dominante von G Dur");
    expect(modulationText(en, reason(C, G, "dominant"))).toBe("D7 is the dominant of G major");
    expect(modulationText(de, reason(C, G, "iiV"))).toBe("Am7–D7 ist die ii–V-Kadenz von G Dur");
    expect(modulationText(en, reason(C, { tonic: "A", scale: "minor" }, "iiV"))).toBe("Bm7♭5–E7 is the ii–V cadence of A minor");
  });

  it("chromatisch: Tritonus-Substitut oder Leittonakkord", () => {
    expect(modulationText(de, reason(C, G, "chromatic"))).toBe("A♭7 löst als Tritonus-Substitut halbtonabwärts nach Gmaj7 auf");
    expect(modulationText(en, reason(C, G, "chromatic"))).toBe("A♭7 resolves down a half step to Gmaj7 as a tritone substitution");
    const lt = reason(C, G, "chromatic", makeChord("Ab", "7"));
    expect(modulationText(de, lt)).toBe("F♯°7 führt als Leittonakkord halbtonaufwärts nach Gmaj7");
    expect(modulationText(en, lt)).toBe("F♯°7 leads up a half step to Gmaj7 as a leading-tone chord");
  });

  it("direkt", () => {
    expect(modulationText(de, reason(C, G, "direct"))).toBe("Harter Schnitt nach G Dur, im Pop als „Truck Driver’s Gear Change“ bekannt");
    expect(modulationText(en, reason(C, { tonic: "D", scale: "dorian" }, "direct"))).toBe(
      "Hard cut to D Dorian, known in pop as the “truck driver’s gear change”",
    );
  });
});
