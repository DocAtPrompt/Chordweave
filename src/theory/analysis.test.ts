import { describe, expect, it } from "vitest";
import { makeChord } from "./chords";
import { analyze, romanNumeral } from "./analysis";
import { detectChord } from "./detect";

const C = { tonic: "C", scale: "major" };
const Am = { tonic: "A", scale: "minor" };

describe("romanNumeral", () => {
  it("schreibt Stufen mit Groß-/Kleinschreibung", () => {
    expect(romanNumeral(0, "maj7")).toBe("Imaj7");
    expect(romanNumeral(2, "m7")).toBe("ii7");
    expect(romanNumeral(11, "m7b5")).toBe("viiø7");
    expect(romanNumeral(8, "maj")).toBe("♭VI");
  });
});

describe("analyze", () => {
  it("erkennt leitereigene Akkorde", () => {
    const a = analyze(makeChord("D", "m7", { extensions: ["9"] }), C);
    expect(a).toMatchObject({ roman: "ii7", func: "S", category: "diatonic", kind: "diatonic" });
  });
  it("erkennt Zwischendominanten", () => {
    expect(analyze(makeChord("A", "7"), C)).toMatchObject({ roman: "V7/ii", category: "secondary", func: "D" });
    expect(analyze(makeChord("D", "7"), C)).toMatchObject({ roman: "V7/V", category: "secondary" });
    expect(analyze(makeChord("C", "7"), C)).toMatchObject({ roman: "V7/IV", category: "secondary" });
  });
  it("erkennt Tritonus-Substitutionen", () => {
    expect(analyze(makeChord("Db", "7"), C)).toMatchObject({ roman: "subV7", category: "tritoneSub" });
    expect(analyze(makeChord("Eb", "7"), C)).toMatchObject({ roman: "subV7/ii", category: "tritoneSub" });
  });
  it("erkennt den Neapolitaner", () => {
    expect(analyze(makeChord("Db", "maj"), C)).toMatchObject({ roman: "N", category: "neapolitan", kind: "neapolitan" });
  });
  it("erkennt geborgte Akkorde", () => {
    const a = analyze(makeChord("F", "m"), C);
    expect(a).toMatchObject({ roman: "iv", category: "borrowed", kind: "borrowed", source: "minor" });
    expect(analyze(makeChord("Bb", "maj"), C)).toMatchObject({ roman: "♭VII", category: "borrowed" });
  });
  it("behandelt die harmonische Dominante in Moll als leitereigen", () => {
    expect(analyze(makeChord("E", "7"), Am)).toMatchObject({ category: "diatonic", func: "D", roman: "V7" });
    expect(analyze(makeChord("G#", "dim7"), Am)).toMatchObject({ category: "diatonic", func: "D", roman: "vii°7" });
    expect(analyze(makeChord("E", "7"), Am).kind).toBe("harmonicMinorDominant");
    expect(analyze(makeChord("G#", "dim7"), Am).kind).toBe("harmonicMinorDominant");
  });
  it("nutzt harmonisch Moll als erste Quelle in Moll", () => {
    const a = analyze(makeChord("C", "aug"), Am);
    expect(a).toMatchObject({ category: "borrowed", source: "harmonicMinor" });
  });
  it("erkennt chromatische Medianten", () => {
    const a = analyze(makeChord("Eb", "m"), C);
    expect(a).toMatchObject({ roman: "♭iii", category: "chromatic", kind: "chromaticMediant", func: null });
    expect(analyze(makeChord("F#", "maj"), C)).toMatchObject({ category: "chromatic", kind: "chromatic" });
  });
});

describe("Stufen aus buchstabierten Intervallen", () => {
  const roman = (root: string, q: Parameters<typeof makeChord>[1], key = C) => analyze(makeChord(root, q), key).roman;
  it("unterscheidet erhöhte und erniedrigte Stufen", () => {
    expect(roman("F#", "m7b5", { tonic: "C", scale: "lydian" })).toBe("♯ivø7");
    expect(roman("C#", "dim7")).toBe("♯i°7");
    expect(roman("F#", "dim7")).toBe("♯iv°7");
    expect(roman("D#", "dim7")).toBe("♯ii°7");
    expect(roman("Ab", "maj")).toBe("♭VI");
    expect(roman("B", "m7b5")).toBe("viiø7");
  });
  it("funktioniert in Kreuz- und B-Tonarten", () => {
    const Gb = { tonic: "Gb", scale: "major" };
    const Fs = { tonic: "F#", scale: "major" };
    expect(roman("Cb", "maj", Gb)).toBe("IV");
    expect(roman("Db", "7", Gb)).toBe("V7");
    expect(roman("E#", "m7b5", Fs)).toBe("viiø7");
  });
});

describe("Tritonus-Substitution und Backdoor", () => {
  it("behandelt B♭7 als geborgt (Backdoor)", () => {
    const a = analyze(makeChord("Bb", "7"), C);
    expect(a).toMatchObject({ category: "borrowed", roman: "♭VII7", source: "minor" });
  });
  it("behandelt F7 als geborgt aus Dorisch", () => {
    const a = analyze(makeChord("F", "7"), C);
    expect(a).toMatchObject({ category: "borrowed", roman: "IV7", source: "dorian" });
  });
  it("erkennt subV7 nur für I, ii und V", () => {
    expect(analyze(makeChord("Db", "7"), C).roman).toBe("subV7");
    expect(analyze(makeChord("Eb", "7"), C).roman).toBe("subV7/ii");
    expect(analyze(makeChord("Ab", "7"), C)).toMatchObject({ roman: "subV7/V", category: "tritoneSub" });
  });
});

describe("strukturierte Analysefelder", () => {
  it("liefert das Auflösungsziel der Zwischendominante", () => {
    const a = analyze(makeChord("A", "7"), C);
    expect(a.target).toMatchObject({ root: "D", quality: "m" });
  });
  it("liefert Ziel und ersetzte Dominante der Tritonus-Substitution", () => {
    const a = analyze(makeChord("Db", "7"), C);
    expect(a.target).toMatchObject({ root: "C" });
    expect(a.replaces).toMatchObject({ root: "G", quality: "7" });
  });
  it("liefert die Quellskala geborgter Akkorde", () => {
    expect(analyze(makeChord("F", "m"), C).source).toBe("minor");
  });
});

describe("enharmonische Umdeutung", () => {
  it("deutet leitereigene Töne in der Schreibweise der Tonart", () => {
    expect(analyze(makeChord("Ab", "m"), { tonic: "E", scale: "major" }).roman).toBe("iii");
    expect(analyze(makeChord("Db", "maj"), { tonic: "F#", scale: "major" }).roman).toBe("V");
    expect(analyze(makeChord("B", "maj"), { tonic: "Gb", scale: "major" }).roman).toBe("IV");
    expect(analyze(makeChord("F#", "m"), { tonic: "Db", scale: "minor" }).roman).toBe("iv");
  });
  it("funktioniert mit erkannten Akkorden", () => {
    expect(analyze(detectChord([68, 71, 75])!, { tonic: "E", scale: "major" }).roman).toBe("iii");
  });
});

describe("analyze – modusabhängige Funktionen", () => {
  it("ordnet ♭VI in Dur der Subdominante zu", () => {
    expect(analyze(makeChord("Ab", "maj"), C)).toMatchObject({ roman: "♭VI", func: "S", category: "borrowed" });
  });
  it("ordnet VII in Moll der Dominante zu", () => {
    expect(analyze(makeChord("G", "maj"), Am)).toMatchObject({ roman: "♭VII", func: "D", category: "diatonic" });
  });
});

describe("analyze – verminderter Durchgang", () => {
  it("erkennt verminderte Akkorde einen Halbton unter einer Stufe", () => {
    expect(analyze(makeChord("C#", "dim7"), C)).toMatchObject({ roman: "♯i°7", category: "passingDim", func: "D" });
    expect(analyze(makeChord("C#", "dim7"), C).target?.root).toBe("D");
    expect(analyze(makeChord("F#", "dim7"), C)).toMatchObject({ category: "passingDim" });
    expect(analyze(makeChord("D#", "dim"), C).target).toMatchObject({ root: "E", quality: "m" });
  });
  it("lässt leitereigene und geborgte verminderte Akkorde unverändert", () => {
    expect(analyze(makeChord("B", "dim"), C).category).toBe("diatonic");
    expect(analyze(makeChord("B", "dim7"), C).category).toBe("borrowed");
    expect(analyze(makeChord("B", "dim7"), C).func).toBe("D");
  });
  it("erkennt ♯v°7 als Durchgang zur vi, obwohl es in harmonisch Moll vorkommt", () => {
    expect(analyze(makeChord("G#", "dim7"), C)).toMatchObject({ roman: "♯v°7", category: "passingDim", func: "D" });
    expect(analyze(makeChord("G#", "dim7"), C).target).toMatchObject({ root: "A", quality: "m" });
  });
  it("lässt normal geliehene verminderte Akkorde geborgt", () => {
    expect(analyze(makeChord("E", "dim"), C)).toMatchObject({ category: "borrowed", source: "mixolydian" });
    expect(analyze(makeChord("E", "m7b5"), C)).toMatchObject({ category: "borrowed", source: "mixolydian" });
    expect(analyze(makeChord("F#", "dim"), Am)).toMatchObject({ category: "borrowed", source: "melodicMinor" });
    expect(analyze(makeChord("A", "dim"), { tonic: "C", scale: "minor" })).toMatchObject({ category: "borrowed" });
    expect(analyze(makeChord("Ab", "dim7"), C)).toMatchObject({ category: "passingDim" });
  });
  it("führt keinen Durchgang zu einem übermäßigen Ziel", () => {
    expect(analyze(makeChord("B", "dim7"), { tonic: "A", scale: "melodicMinor" }).category).not.toBe("passingDim");
  });
  it("nimmt in Moll die Dur-Dominante als Ziel des Durchgangs zur V", () => {
    expect(analyze(makeChord("D#", "dim7"), Am).target).toMatchObject({ root: "E", quality: "maj" });
    expect(analyze(makeChord("C#", "dim7"), Am)).toMatchObject({ category: "passingDim" });
    expect(analyze(makeChord("C#", "dim7"), Am).target).toMatchObject({ root: "D", quality: "m" });
    expect(analyze(makeChord("G#", "dim7"), { tonic: "D", scale: "dorian" }).target).toMatchObject({ root: "A", quality: "maj" });
  });
});

describe("Analyse-Art (kind)", () => {
  it("entspricht der Kategorie, außer den Unterarten von leitereigen und chromatisch", () => {
    for (const tonic of ["C", "Eb", "F#", "A"]) {
      for (const scale of ["major", "minor", "dorian", "harmonicMinor"]) {
        const key = { tonic, scale };
        for (const root of ["C", "C#", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]) {
          for (const q of ["maj", "m", "7", "dim", "dim7", "aug", "m7b5"] as const) {
            const a = analyze(makeChord(root, q), key);
            if (a.kind === "harmonicMinorDominant") expect(a).toMatchObject({ category: "diatonic", func: "D" });
            else if (a.kind === "chromaticMediant") expect(a.category).toBe("chromatic");
            else expect(a.kind).toBe(a.category);
          }
        }
      }
    }
  });
  it("setzt die Art für Zwischendominante, Tritonus-Substitution und Durchgang", () => {
    expect(analyze(makeChord("A", "7"), C).kind).toBe("secondary");
    expect(analyze(makeChord("Db", "7"), C).kind).toBe("tritoneSub");
    expect(analyze(makeChord("C#", "dim7"), C).kind).toBe("passingDim");
  });
});
