import { describe, expect, it } from "vitest";
import type { LeadsheetTag } from "../../notation/leadsheet";
import { makeFmt } from "../fmt";
import { leadsheetLabelText, leadsheetMeta } from "./leadsheet";

const de = makeFmt("de");
const en = makeFmt("en");

describe("leadsheetMeta", () => {
  const M44 = { num: 4, den: 4 } as const;
  it("Tonart in der Oberflächensprache, Tempo gerundet, Taktart", () => {
    expect(leadsheetMeta(de, { tonic: "Bb", scale: "major" }, 96.4, M44)).toBe("B♭ Dur · 96 BPM · 4/4");
    expect(leadsheetMeta(en, { tonic: "D", scale: "dorian" }, 120, M44)).toBe("D Dorian · 120 BPM · 4/4");
  });

  it("mit Tonartwechseln: Anfangstonart ergänzt", () => {
    expect(leadsheetMeta(de, { tonic: "C", scale: "major" }, 90, M44, true)).toBe("C Dur mit Tonartwechseln · 90 BPM · 4/4");
    expect(leadsheetMeta(en, { tonic: "A", scale: "minor" }, 90, M44, true)).toBe("A minor with key changes · 90 BPM · 4/4");
  });

  it("Anfangstaktart mit Gruppierung bei 5/8 und 7/8; mit Taktartwechseln ergänzt", () => {
    const C = { tonic: "C", scale: "major" } as const;
    expect(leadsheetMeta(de, C, 90, { num: 6, den: 8 })).toBe("C Dur · 90 BPM · 6/8");
    expect(leadsheetMeta(de, C, 90, { num: 7, den: 8 })).toBe("C Dur · 90 BPM · 7/8 (2+2+3)");
    expect(leadsheetMeta(en, C, 90, { num: 5, den: 8, groups: [2, 3] })).toBe("C major · 90 BPM · 5/8 (2+3)");
    expect(leadsheetMeta(de, C, 90, { num: 3, den: 4 }, false, true)).toBe("C Dur · 90 BPM · 3/4 mit Taktartwechseln");
    expect(leadsheetMeta(en, C, 90, { num: 3, den: 4 }, true, true)).toBe("C major with key changes · 90 BPM · 3/4 with time signature changes");
  });
});

describe("leadsheetLabelText", () => {
  it("Stufe und Kurzform", () => {
    expect(leadsheetLabelText(de, { roman: "V7/ii", tag: "secondary" })).toEqual(["V7/ii", "Zwischendom."]);
    expect(leadsheetLabelText(en, { roman: "ii7", tag: "S" })).toEqual(["ii7", "Subdom."]);
    expect(leadsheetLabelText(de, { roman: "I", tag: null })).toEqual(["I", ""]);
  });

  it("jede Kurzform hat in beiden Sprachen einen Text", () => {
    const tags: LeadsheetTag[] = [
      "T", "S", "D", "secondary", "tritoneSub", "neapolitan", "borrowed", "passingDim", "chromaticMediant", "chromatic",
    ];
    for (const f of [de, en]) {
      for (const tag of tags) {
        const [, text] = leadsheetLabelText(f, { roman: "x", tag });
        expect(text).not.toBe("");
        expect(text).not.toContain("leadsheet.");
      }
    }
  });
});
