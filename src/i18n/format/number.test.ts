import { describe, expect, it } from "vitest";
import { makeFmt } from "../fmt";
import { msText, percentText, secondsText } from "./number";

const de = makeFmt("de");
const en = makeFmt("en");

describe("Zahlen", () => {
  it("Dezimalzahlen in der Schreibweise der Sprache", () => {
    expect(de.num(120, 1)).toBe("120,0");
    expect(en.num(44.1, 1)).toBe("44.1");
  });
  it("Prozent mit bzw. ohne Leerzeichen", () => {
    expect(percentText(de, 12)).toBe("12 %");
    expect(percentText(en, 12)).toBe("12%");
    expect(percentText(de, 12.4)).toBe("12 %");
  });
  it("Millisekunden", () => {
    expect(msText(de, 40)).toBe("40 ms");
    expect(msText(en, 40)).toBe("40 ms");
  });
  it("Sekunden mit Nachkommastellen", () => {
    expect(secondsText(de, 1.5, 1)).toBe("1,5 s");
    expect(secondsText(en, 1.5, 1)).toBe("1.5 s");
    expect(secondsText(de, 3)).toBe("3 s");
  });
});
