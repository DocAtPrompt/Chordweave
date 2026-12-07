import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord } from "./chords";
import { detectChord, displayChord, shownSymbol } from "./detect";

const name = (m: number[]) => {
  const c = detectChord(m);
  return c ? chordSymbol(c) : null;
};

describe("detectChord", () => {
  it("erkennt Grundstellungen", () => {
    expect(name([60, 64, 67])).toBe("C");
    expect(name([62, 65, 69, 72])).toBe("Dm7");
  });
  it("erkennt Umkehrungen als Slash-Akkord", () => {
    expect(name([64, 67, 72])).toBe("C/E");
  });
  it("erkennt Optionen", () => {
    expect(name([62, 65, 69, 72, 76])).toBe("Dm9");
    expect(name([60, 64, 67, 69])).toBe("C6");
  });
  it("liefert null bei zu wenig oder unklaren Tönen", () => {
    expect(name([60])).toBeNull();
    expect(detectChord([60, 61])).toBeNull();
  });
});

describe("displayChord", () => {
  it("zeigt bei eigenen Tönen den erkannten Akkord", () => {
    const c = { ...makeChord("C", "maj"), customNotes: [57, 60, 64] };
    expect(displayChord(c)).toMatchObject({ root: "A", quality: "m" });
  });
  it("behält den Akkord ohne oder mit zu wenigen eigenen Tönen", () => {
    const c = makeChord("C", "maj");
    expect(displayChord(c)).toBe(c);
    const one = { ...c, customNotes: [60] };
    expect(displayChord(one)).toBe(one);
  });
  it("behält den Akkord, wenn nichts erkannt wird", () => {
    const c = { ...makeChord("C", "maj"), customNotes: [60, 61, 62] };
    expect(displayChord(c)).toBe(c);
  });
});

describe("shownSymbol: ein Symbol für Timeline, Inspektor, Leadsheet, Text-Export, Notenansicht", () => {
  it("neue Darstellung mit Umkehrung als Slash, Slash-Bass als Slash, alte Darstellung ohne", () => {
    expect(shownSymbol(makeChord("G", "7", { inversion: 1, split: true }))).toBe("G7/B");
    expect(shownSymbol(makeChord("D", "m7", { inversion: 3, split: true }))).toBe("Dm7/C");
    expect(shownSymbol(makeChord("C", "maj", { bass: "D", split: true }))).toBe("C/D");
    expect(shownSymbol(makeChord("G", "7", { inversion: 1 }))).toBe("G7");
    expect(shownSymbol(makeChord("C", "maj", { split: true }))).toBe("C");
  });
});
