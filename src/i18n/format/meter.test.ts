import { describe, expect, it } from "vitest";
import { METERS, type Meter } from "../../meter";
import { meterHint } from "../../export/text";
import { makeFmt } from "../fmt";
import { lengthNumber, lengthText, meterBaseText, meterMarkHint, meterText, shortBarText, timelineTitle } from "./meter";

const de = makeFmt("de");
const en = makeFmt("en");
const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });

describe("meterText", () => {
  it("„7/8“, Gruppierung nur bei wählbarer Gruppierung (5/8, 7/8)", () => {
    expect(meterText(de, m(3, 4))).toBe("3/4");
    expect(meterText(de, m(6, 8))).toBe("6/8");
    expect(meterText(de, m(12, 8))).toBe("12/8");
    expect(meterText(de, m(7, 8))).toBe("7/8 (2+2+3)");
    expect(meterText(en, m(7, 8, [3, 2, 2]))).toBe("7/8 (3+2+2)");
    expect(meterText(en, m(5, 8, [2, 3]))).toBe("5/8 (2+3)");
  });
  it("ohne Gruppierung (Auswahl im Dialog)", () => {
    expect(meterBaseText(de, m(7, 8, [3, 2, 2]))).toBe("7/8");
    expect(meterBaseText(en, m(12, 8))).toBe("12/8");
  });
  it("alle Taktarten ohne Platzhalter-Reste", () => {
    for (const f of [de, en]) for (const x of METERS) expect(meterText(f, x)).not.toMatch(/[{}]/);
  });
  it("Pattern-Taktarten (ohne Gruppen-Feld) wie in der Auswahlliste des Pattern-Editors", () => {
    expect(meterText(de, { num: 3, den: 4 })).toBe("3/4");
    expect(meterText(de, { num: 7, den: 8 })).toBe("7/8 (2+2+3)");
    expect(meterText(en, { num: 5, den: 8, groups: [2, 3] })).toBe("5/8 (2+3)");
  });
  it("meterHint (export/, satzfrei) liefert in beiden Sprachen denselben Text wie meterText", () => {
    const extra = [m(5, 8, [3, 2]), m(7, 8, [3, 2, 2]), m(7, 8, [2, 3, 2])];
    for (const x of [...METERS, ...extra]) for (const f of [de, en]) expect(meterHint(x)).toBe(meterText(f, x));
  });
  it("Hinweis am Fähnchen", () => {
    expect(meterMarkHint(de, m(7, 8))).toBe("Taktartwechsel: ab hier gilt 7/8 (2+2+3)");
    expect(meterMarkHint(en, m(6, 8))).toBe("Time signature change: 6/8 from here");
  });
});

describe("Längen in Zählzeit-Einheiten", () => {
  it("x/4 in Vierteln, x/8 in Achteln (Singular/Plural)", () => {
    expect(lengthText(de, 3, m(3, 4))).toBe("3 Viertel");
    expect(lengthText(de, 3, m(6, 8))).toBe("6 Achtel");
    expect(lengthText(de, 0.5, m(7, 8))).toBe("1 Achtel");
    expect(lengthText(en, 1, m(4, 4))).toBe("1 quarter");
    expect(lengthText(en, 3, m(6, 8))).toBe("6 eighths");
    expect(lengthText(en, 0.5, m(5, 8))).toBe("1 eighth");
  });
  it("Bruchteile in der Schreibweise der Sprache", () => {
    expect(lengthText(de, 1.5, m(4, 4))).toBe("1,5 Viertel");
    expect(lengthText(en, 1.5, m(4, 4))).toBe("1.5 quarters");
    expect(lengthNumber(de, 1.5, m(4, 4))).toBe("1,5");
    expect(lengthNumber(de, 3, m(6, 8))).toBe("6");
  });
});

describe("verkürzter Takt", () => {
  it("Hinweis mit Taktnummer und Länge in der Taktart des Takts", () => {
    const bar = { start: 4, length: 1.5, meter: m(6, 8), short: true, pulses: [4] };
    expect(shortBarText(de, 2, bar)).toBe("Takt 2 (6/8) verkürzt auf 3 Achtel – vor einem Taktartwechsel");
    expect(shortBarText(en, 2, bar)).toBe("Bar 2 (6/8) shortened to 3 eighths – before a time signature change");
  });
});

describe("Titel der Timeline", () => {
  it("Länge in Vierteln, halbe Viertel in der Schreibweise der Sprache", () => {
    expect(timelineTitle(de, 1)).toBe("Timeline · 1 Beat");
    expect(timelineTitle(de, 16)).toBe("Timeline · 16 Beats");
    expect(timelineTitle(de, 3.5)).toBe("Timeline · 3,5 Beats");
    expect(timelineTitle(en, 3.5)).toBe("Timeline · 3.5 beats");
    expect(timelineTitle(en, 1)).toBe("Timeline · 1 beat");
  });
});
