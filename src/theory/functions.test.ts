import { describe, expect, it } from "vitest";
import { functionOf, isMajorLike } from "./functions";

const C = { tonic: "C", scale: "major" };
const Am = { tonic: "A", scale: "minor" };

describe("functionOf", () => {
  it("ordnet in Dur zu", () => {
    expect([0, 2, 4, 5, 7, 9, 11].map((s) => functionOf(s, C))).toEqual(["T", "S", "T", "S", "D", "T", "D"]);
  });
  it("behandelt ♭III, ♭VI und ♭VII in Dur als geborgte Stufen", () => {
    expect(functionOf(3, C)).toBe("T");
    expect(functionOf(8, C)).toBe("S");
    expect(functionOf(10, C)).toBe("S");
  });
  it("ordnet in Moll zu: VI Subdominante, VII Dominante", () => {
    expect([0, 2, 3, 5, 7, 8, 10].map((s) => functionOf(s, Am))).toEqual(["T", "S", "T", "S", "D", "S", "D"]);
  });
  it("ordnet die große Sexte in Moll-artigen Tonarten der Subdominante zu", () => {
    expect(functionOf(9, { tonic: "D", scale: "dorian" })).toBe("S");
    expect(functionOf(9, Am)).toBe("S");
  });
  it("normalisiert negative und große Abstände", () => {
    expect(functionOf(-5, C)).toBe("D");
    expect(functionOf(19, C)).toBe("D");
  });
  it("wählt die Tabelle über die große Terz der Skala", () => {
    expect(isMajorLike({ tonic: "D", scale: "mixolydian" })).toBe(true);
    expect(isMajorLike({ tonic: "D", scale: "dorian" })).toBe(false);
  });
});
