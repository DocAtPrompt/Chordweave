import { describe, expect, it } from "vitest";
import { makeFmt } from "../fmt";
import { fretText, simplifiedText } from "./grip";

const de = makeFmt("de");
const en = makeFmt("en");

describe("fretText", () => {
  it("Deutsch: Ordnungszahl mit Punkt", () => {
    expect([1, 2, 3, 5, 12].map((n) => fretText(de, n))).toEqual(["1. Bund", "2. Bund", "3. Bund", "5. Bund", "12. Bund"]);
  });
  it("Englisch: st/nd/rd/th", () => {
    expect([1, 2, 3, 4, 5, 11, 12, 13].map((n) => fretText(en, n))).toEqual([
      "1st fret", "2nd fret", "3rd fret", "4th fret", "5th fret", "11th fret", "12th fret", "13th fret",
    ]);
  });
});

describe("simplifiedText", () => {
  it("listet die weggelassenen Optionen mit ♭/♯", () => {
    expect(simplifiedText(de, ["13"])).toBe("vereinfacht: ohne 13");
    expect(simplifiedText(en, ["b9", "#11"])).toBe("simplified: without ♭9, ♯11");
  });
});
