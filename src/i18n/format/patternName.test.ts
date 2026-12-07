import { describe, expect, it } from "vitest";
import { copyName } from "../../pattern/model";
import { MESSAGES, makeFmt } from "../fmt";
import { LOCALES } from "../types";
import { displayPatternName } from "./patternName";

const de = makeFmt("de");
const en = makeFmt("en");

describe("displayPatternName", () => {
  it("zeigt Vorlagennamen in der aktuellen Sprache", () => {
    expect(displayPatternName(en, "Liegend")).toBe("Sustained");
    expect(displayPatternName(de, "Sustained")).toBe("Liegend");
    expect(displayPatternName(en, "Arp ↑ 16tel")).toBe("Arp ↑ 16ths");
    expect(displayPatternName(de, "Viertel")).toBe("Viertel");
  });
  it("lässt eigene Namen und Kopien unverändert", () => {
    expect(displayPatternName(en, "Mein Groove")).toBe("Mein Groove");
    expect(displayPatternName(en, "Liegend Kopie")).toBe("Liegend Kopie");
    expect(displayPatternName(en, "liegend")).toBe("liegend");
  });
});

describe("copyName mit den Kopie-Suffixen aus de.ts/en.ts", () => {
  const suffixes = LOCALES.map((l) => MESSAGES[l].common.copySuffix);

  it.each(LOCALES)("stapelt das Suffix der Sprache %s nicht", (locale) => {
    const suffix = MESSAGES[locale].common.copySuffix;
    expect(copyName(copyName("X", suffix), suffix)).toBe(`X ${suffix}`);
    expect(copyName("X (C)", suffix)).toBe(`X ${suffix}`);
  });

  it("ersetzt beim Sprachwechsel das Suffix der anderen Sprache", () => {
    for (const from of suffixes) for (const to of suffixes) expect(copyName(`X ${from}`, to)).toBe(`X ${to}`);
    expect(copyName("X Kopie", MESSAGES.en.common.copySuffix)).toBe("X Copy");
  });
});
