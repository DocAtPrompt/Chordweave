import { describe, expect, it } from "vitest";
import { chordSymbol } from "./chords";
import { buildPalette } from "./palette";

const rowNames = (tonic: string, scale: string, sevenths: boolean) =>
  Object.fromEntries(
    buildPalette({ tonic, scale }, sevenths).map((r) => [r.id, r.entries.map((e) => chordSymbol(e.chord))]),
  );

describe("buildPalette", () => {
  const rows = rowNames("C", "major", true);
  it("gruppiert leitereigene Akkorde nach Funktion", () => {
    expect(rows.T).toEqual(["Cmaj7", "Em7", "Am7"]);
    expect(rows.S).toEqual(["Dm7", "Fmaj7"]);
    expect(rows.D).toEqual(["G7", "Bm7♭5"]);
  });
  it("liefert Zwischendominanten", () => {
    expect(rows.secondary).toEqual(["A7", "B7", "C7", "D7", "E7"]);
  });
  it("liefert Substitute inkl. Neapolitaner", () => {
    expect(rows.subs[0]).toBe("D♭7");
    expect(rows.subs).toContain("E♭7");
    expect(rows.subs).toContain("D♭");
  });
  it("liefert geborgte Akkorde ohne Duplikate", () => {
    expect(rows.borrowed).toContain("Fm7");
    expect(rows.borrowed).toContain("A♭maj7");
    expect(rows.borrowed).toContain("B♭maj7");
    expect(new Set(rows.borrowed).size).toBe(rows.borrowed.length);
    expect(rows.borrowed.length).toBeLessThanOrEqual(10);
  });
  it("markiert Einträge mit Analyse", () => {
    const row = buildPalette({ tonic: "C", scale: "major" }, true).find((r) => r.id === "secondary")!;
    expect(row.entries[0].analysis.category).toBe("secondary");
  });
  it("funktioniert für exotische Skalen", () => {
    expect(() => buildPalette({ tonic: "D", scale: "hirajoshi" }, true)).not.toThrow();
    expect(() => buildPalette({ tonic: "F#", scale: "altered" }, false)).not.toThrow();
  });
});

describe("buildPalette – Substitute und Moll-Dominante", () => {
  it("baut Tritonus-Substitute nur für I, ii und V", () => {
    const rows = rowNames("C", "major", true);
    expect(rows.subs).toEqual(["D♭7", "E♭7", "A♭7", "D♭"]);
    expect(rows.borrowed).toContain("B♭7");
  });
  it("ergänzt in Moll die harmonische Dominante", () => {
    const rows = rowNames("A", "minor", true);
    expect(rows.D).toContain("E7");
    expect(rows.D).toContain("G♯°7");
    expect(rows.borrowed).not.toContain("E7");
    expect(rows.borrowed).not.toContain("G♯°7");
    const d = buildPalette({ tonic: "A", scale: "minor" }, true).find((r) => r.id === "D")!;
    for (const e of d.entries) expect(e.analysis.category).toBe("diatonic");
  });
  it("nutzt Dreiklänge ohne Septimen", () => {
    const rows = rowNames("A", "minor", false);
    expect(rows.D).toContain("E");
    expect(rows.D).toContain("G♯°");
  });
});

describe("buildPalette – geborgte verminderte Dreiklänge", () => {
  it("zeigt E° in C ohne Septakkorde in der Zeile „Geborgt“", () => {
    const borrowed = buildPalette({ tonic: "C", scale: "major" }, false).find((r) => r.id === "borrowed")!;
    expect(borrowed.entries.map((e) => chordSymbol(e.chord))).toContain("E°");
  });
});
