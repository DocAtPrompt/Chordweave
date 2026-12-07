import { describe, expect, it } from "vitest";
import { SCALES } from "../../theory/scales";
import { dynKey, makeFmt } from "../fmt";
import { keyText } from "./key";

const de = makeFmt("de");
const en = makeFmt("en");

describe("keyText", () => {
  it("benennt Tonarten kurz für Fließtext", () => {
    expect(keyText(de, { tonic: "C", scale: "major" })).toBe("C Dur");
    expect(keyText(de, { tonic: "Bb", scale: "minor" })).toBe("B♭ Moll");
    expect(keyText(de, { tonic: "C", scale: "mixolydian" })).toBe("C Mixolydisch");
  });
  it("beide Sprachen", () => {
    expect(keyText(de, { tonic: "Eb", scale: "major" })).toBe("E♭ Dur");
    expect(keyText(en, { tonic: "F#", scale: "minor" })).toBe("F♯ minor");
    expect(keyText(de, { tonic: "D", scale: "dorian" })).toBe("D Dorisch");
    expect(keyText(en, { tonic: "D", scale: "dorian" })).toBe("D Dorian");
    expect(keyText(en, { tonic: "E", scale: "phrygianDominant" })).toBe("E Phrygian dominant");
  });
  it("andere Skalen im Fließtext klein (EN), DE unverändert", () => {
    expect(keyText(en, { tonic: "A", scale: "harmonicMinor" })).toBe("A harmonic minor");
    expect(keyText(en, { tonic: "C", scale: "wholeTone" })).toBe("C whole tone");
    expect(keyText(de, { tonic: "A", scale: "harmonicMinor" })).toBe("A Harmonisch Moll");
  });
});

describe("Skalennamen", () => {
  it("jede Skala hat in beiden Sprachen einen Namen", () => {
    for (const s of SCALES) {
      const key = dynKey(`scales.${s.id}`);
      expect(de.t(key), s.id).not.toBe(key);
      expect(en.t(key), s.id).not.toBe(key);
    }
  });
  it("Stichproben: deutsche und englische Skalennamen", () => {
    expect(de.t("scales.major")).toBe("Dur (Ionisch)");
    expect(de.t("scales.diminishedHW")).toBe("Vermindert (HT/GT)");
    expect(en.t("scales.minor")).toBe("Minor (Aeolian)");
    expect(en.t("scaleGroups.basic")).toBe("Major, minor & church modes");
  });
});
