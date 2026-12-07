import { describe, expect, it } from "vitest";
import { BASE_DB, masterDb, partDb } from "./level";

describe("masterDb", () => {
  it("Mitte = Grundpegel, oben +6 dB, unten stumm", () => {
    expect(masterDb(0.5)).toBeCloseTo(BASE_DB);
    expect(masterDb(1)).toBeCloseTo(BASE_DB + 6.02, 1);
    expect(masterDb(0)).toBe(-Infinity);
  });
  it("begrenzt und fängt ungültige Werte ab", () => {
    expect(masterDb(2)).toBe(masterDb(1));
    expect(masterDb(Number.NaN)).toBeCloseTo(BASE_DB);
  });
});

describe("partDb (Melodie-Lautstärke)", () => {
  it("Mitte = unverändert, oben +6 dB, unten stumm, ungültig = Mitte", () => {
    expect(partDb(0.5)).toBeCloseTo(0);
    expect(partDb(1)).toBeCloseTo(6.02, 1);
    expect(partDb(0)).toBe(-Infinity);
    expect(partDb(Number.NaN)).toBeCloseTo(0);
  });
});
