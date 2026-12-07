import { describe, expect, it } from "vitest";
import { detectChordInKey } from "../../theory/detect";
import type { Key } from "../../theory/scales";
import { makeFmt } from "../fmt";
import { detectionText, intervalText } from "./detect";

const de = makeFmt("de");
const en = makeFmt("en");
const C: Key = { tonic: "C", scale: "major" };
const text = (f: typeof de, midis: number[], key: Key = C) => detectionText(f, detectChordInKey(midis, key).label!);

describe("detectionText", () => {
  it("Akkord und Ton bleiben sprachneutral", () => {
    expect(text(de, [52, 55, 60])).toBe("C/E");
    expect(text(en, [52, 55, 60])).toBe("C/E");
    expect(text(de, [61], { tonic: "E", scale: "major" })).toBe("C♯");
    expect(text(en, [61], { tonic: "Ab", scale: "major" })).toBe("D♭");
  });
  it("Intervall über dem Bass", () => {
    expect(text(de, [60, 64])).toBe("C (große Terz)");
    expect(text(de, [57, 60, 72])).toBe("A (kleine Terz)");
    expect(text(de, [55, 62])).toBe("G (Quinte)");
    expect(text(de, [66, 72])).toBe("G♭ (Tritonus)");
  });
  it("Intervall auf Englisch", () => {
    expect(text(en, [60, 64])).toBe("C (major third)");
    expect(text(en, [55, 62])).toBe("G (perfect fifth)");
    expect(text(en, [66, 72])).toBe("G♭ (tritone)");
  });
});

describe("Intervallnamen", () => {
  it("alle Abstände 1–11 haben in beiden Sprachen einen Namen", () => {
    for (let n = 1; n <= 11; n++) {
      expect(intervalText(de, n)).not.toMatch(/^intervals\./);
      expect(intervalText(en, n)).not.toMatch(/^intervals\./);
    }
  });
  it("deutsche Namen", () => {
    expect(Array.from({ length: 11 }, (_, i) => intervalText(de, i + 1))).toEqual([
      "kleine Sekunde", "große Sekunde", "kleine Terz", "große Terz", "Quarte", "Tritonus",
      "Quinte", "kleine Sexte", "große Sexte", "kleine Septime", "große Septime",
    ]);
  });
});
