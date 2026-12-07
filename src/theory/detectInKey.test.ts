import { describe, expect, it } from "vitest";
import { QUALITIES, chordSymbol, makeChord, type Chord } from "./chords";
import { detectChordInKey, spellPc } from "./detect";
import { diatonicChords } from "./diatonic";
import { normalizeKey, type Key } from "./scales";
import { voiceChord } from "./voicing";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const sym = (c: Chord | null) => (c ? chordSymbol(c) : null);

describe("detectChordInKey – Grundstellung, Umkehrung, Lage", () => {
  it("erkennt Grundstellung mit Oktave aus der Lage", () => {
    const d = detectChordInKey([60, 64, 67], C);
    expect(d.chord).toMatchObject({ root: "C", quality: "maj", inversion: 0, octave: 4, voicing: "close" });
    expect(d.chord?.bass).toBeUndefined();
    expect(d.label).toEqual({ kind: "chord", symbol: "C" });
  });
  it("gibt Umkehrungen als inversion zurück, nicht als Slash-Bass", () => {
    const first = detectChordInKey([52, 55, 60], C);
    expect(first.chord).toMatchObject({ root: "C", quality: "maj", inversion: 1, octave: 3 });
    expect(first.chord?.bass).toBeUndefined();
    expect(voiceChord(first.chord!)).toEqual([52, 55, 60]);
    expect(first.label).toEqual({ kind: "chord", symbol: "C/E" });
    const second = detectChordInKey([55, 60, 64], C);
    expect(second.chord).toMatchObject({ root: "C", inversion: 2, octave: 3 });
    expect(voiceChord(second.chord!)).toEqual([55, 60, 64]);
  });
  it("erkennt Septakkord-Umkehrungen statt Optionen auf dem Basston", () => {
    // Cmaj7/E nicht als Em(add♭13), G7/B nicht als B°(add♭13)
    expect(detectChordInKey([52, 55, 59, 60], C).chord).toMatchObject({ root: "C", quality: "maj7", inversion: 1 });
    expect(detectChordInKey([47, 50, 53, 55], C).chord).toMatchObject({ root: "G", quality: "7", inversion: 1 });
  });
  it("bildet einen Slash-Akkord, wenn der Bass kein Akkordton ist", () => {
    const d = detectChordInKey([50, 60, 64, 67], C);
    expect(d.chord).toMatchObject({ root: "C", quality: "maj", bass: "D", inversion: 0, extensions: [] });
    expect(d.label).toEqual({ kind: "chord", symbol: "C/D" });
    expect(voiceChord(d.chord!)).toEqual([50, 60, 64, 67]);
  });
  it("bevorzugt die Umkehrung vor einem Slash-Akkord mit leiterfremdem Bass", () => {
    expect(detectChordInKey([46, 60, 64, 67], C).chord).toMatchObject({ root: "C", quality: "7", inversion: 3 });
  });
  it("erkennt Optionen", () => {
    expect(sym(detectChordInKey([62, 65, 69, 72, 76], C).chord)).toBe("Dm9");
    expect(sym(detectChordInKey([60, 64, 67, 69], C).chord)).toBe("C6");
  });
});

describe("detectChordInKey – Shell-Voicings und fehlende Quinte", () => {
  it("erkennt Shell-Voicings (Grundton, Terz, Septime)", () => {
    const c7 = detectChordInKey([48, 52, 58], C).chord!;
    expect(c7).toMatchObject({ root: "C", quality: "7", voicing: "shell", octave: 3 });
    expect(voiceChord(c7)).toEqual([48, 52, 58]);
    expect(sym(detectChordInKey([48, 52, 59], C).chord)).toBe("Cmaj7");
    expect(sym(detectChordInKey([50, 53, 60], C).chord)).toBe("Dm7");
    expect(sym(detectChordInKey([43, 47, 53], C).chord)).toBe("G7");
    expect(sym(detectChordInKey([48, 52, 58, 62], C).chord)).toBe("C9");
  });
  it("lässt bei Septakkorden die reine Quinte weg", () => {
    expect(sym(detectChordInKey([55, 59, 65, 69], C).chord)).toBe("G9");
    expect(sym(detectChordInKey([57, 60, 67], Am).chord)).toBe("Am7");
  });
  it("verlangt bei Dreiklängen und veränderten Quinten die Quinte", () => {
    // E-G-C ist C/E, nicht Em ohne Quinte mit ♭13
    expect(detectChordInKey([52, 55, 60], C).chord).toMatchObject({ root: "C", inversion: 1 });
    // C-E♭-B♭ ohne G♭ ist Cm7, nicht Cm7♭5
    expect(sym(detectChordInKey([48, 51, 58], C).chord)).toBe("Cm7");
    // C-E-D: kein Dreiklang ohne Quinte
    expect(detectChordInKey([60, 62, 64], C).chord).toBeNull();
  });
  it("lässt die Quinte nur bei echten Septakkorden weg", () => {
    // C-E-A: Am/C, nicht C6 ohne Quinte; D-C-E-G: C/D, nicht D9sus4 ohne Quinte
    expect(detectChordInKey([60, 64, 69], C).chord).toMatchObject({ root: "A", quality: "m", inversion: 1 });
    expect(detectChordInKey([50, 60, 64, 67], C).chord).toMatchObject({ root: "C", bass: "D" });
  });
  it("erkennt Optionen auch ohne Quinte", () => {
    expect(sym(detectChordInKey([50, 53, 60, 64, 67], C).chord)).toBe("Dm11");
    expect(sym(detectChordInKey([48, 52, 59, 66], C).chord)).toBe("Cmaj7♯11");
    expect(sym(detectChordInKey([48, 52, 58, 63], C).chord)).toBe("C7♯9");
  });
});

describe("detectChordInKey – 1 und 2 Töne", () => {
  it("liefert bei einem Ton nur den Tonnamen", () => {
    expect(detectChordInKey([60], C)).toEqual({ chord: null, alternatives: [], label: { kind: "note", note: "C" } });
    expect(detectChordInKey([48, 60, 72], C).label).toEqual({ kind: "note", note: "C" });
    expect(detectChordInKey([61], { tonic: "E", scale: "major" }).label).toEqual({ kind: "note", note: "C♯" });
    expect(detectChordInKey([61], { tonic: "Ab", scale: "major" }).label).toEqual({ kind: "note", note: "D♭" });
  });
  it("deutet zwei Töne als Intervall über dem Bass", () => {
    expect(detectChordInKey([60, 64], C)).toEqual({ chord: null, alternatives: [], label: { kind: "interval", note: "C", interval: 4 } });
    expect(detectChordInKey([57, 60, 72], C).label).toEqual({ kind: "interval", note: "A", interval: 3 });
    expect(detectChordInKey([55, 62], C).label).toEqual({ kind: "interval", note: "G", interval: 7 });
    expect(detectChordInKey([66, 72], C).label).toEqual({ kind: "interval", note: "G♭", interval: 6 });
  });
  it("liefert ohne Töne nichts", () => {
    expect(detectChordInKey([], C)).toEqual({ chord: null, alternatives: [], label: null });
  });
});

describe("detectChordInKey – Schreibweise in allen Tonarten", () => {
  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const KEYS = TONICS.flatMap((t) => ["major", "minor"].map((scale) => normalizeKey({ tonic: t, scale })));

  it("erkennt alle leitereigenen Dreiklänge in allen Lagen mit Tonleiter-Namen", () => {
    for (const key of KEYS) {
      for (const d of diatonicChords(key, false)) {
        for (let inversion = 0; inversion < 3; inversion++) {
          const got = detectChordInKey(voiceChord({ ...d, inversion }), key).chord;
          expect({ key, inversion, got: got && { root: got.root, quality: got.quality, inversion: got.inversion } })
            .toEqual({ key, inversion, got: { root: d.root, quality: d.quality, inversion } });
        }
      }
    }
  });
  it("erkennt alle leitereigenen Septakkorde in Grundstellung, Umkehrungen zumindest als Alternative", () => {
    for (const key of KEYS) {
      for (const d of diatonicChords(key, true)) {
        const root = detectChordInKey(voiceChord(d), key).chord;
        expect({ key, got: root && [root.root, root.quality] }).toEqual({ key, got: [d.root, d.quality] });
        for (let inversion = 1; inversion < 4; inversion++) {
          const det = detectChordInKey(voiceChord({ ...d, inversion }), key);
          const all = [det.chord!, ...det.alternatives].map((c) => [c.root, c.quality].join(" "));
          expect({ key, inversion, all }).toEqual({ key, inversion, all: expect.arrayContaining([`${d.root} ${d.quality}`]) });
        }
      }
    }
  });
  it("schreibt Neapolitaner mit ♭, verminderte Durchgänge mit ♯ (ohne Doppelvorzeichen)", () => {
    expect(detectChordInKey([58, 62, 65], Am).chord?.root).toBe("Bb");
    expect(detectChordInKey([62, 66, 69], { tonic: "C#", scale: "minor" }).chord?.root).toBe("D");
    expect(detectChordInKey([61, 64, 67, 70], C).chord).toMatchObject({ root: "C#", quality: "dim7" });
    expect(detectChordInKey([64, 67, 70, 73], { tonic: "Eb", scale: "major" }).chord).toMatchObject({ root: "E", quality: "dim7" });
    expect(detectChordInKey([67, 70, 73, 76], { tonic: "F#", scale: "major" }).chord?.root).toBe("G");
  });
  it("übernimmt geborgte Töne aus der gleichnamigen Tonart", () => {
    // C♯m in A-Moll (aus A-Dur), A♭ in C-Dur (aus c-Moll)
    expect(detectChordInKey([61, 64, 68], Am).chord?.root).toBe("C#");
    expect(detectChordInKey([56, 60, 63], C).chord?.root).toBe("Ab");
  });
  it("Dur-/Dominantakkorde auf leiterfremdem Grundton: Schreibweise mit möglichst leitereigenen Akkordtönen", () => {
    expect(detectChordInKey([54, 58, 61, 64], C).chord?.root).toBe("F#"); // F♯7 in C, nicht G♭7
    expect(detectChordInKey([61, 65, 68, 71], { tonic: "G", scale: "major" }).chord?.root).toBe("C#"); // C♯7 in G
    expect(detectChordInKey([56, 60, 63], C).chord?.root).toBe("Ab"); // geborgt bleibt geborgt
    expect(detectChordInKey([63, 67, 70, 73], C).chord?.root).toBe("Eb"); // E♭7, nicht D♯7
    expect(spellPc(6, C, "7")).toBe("F#");
    expect(spellPc(6, C)).toBe("Gb"); // ohne Qualität erniedrigt (Nachbarton)
  });
  it("leiterfremde Dominanten: Grundton ohne Doppelvorzeichen, gleich spellPc – alle 17 Grundtöne × Dur/Moll", () => {
    for (const key of KEYS) {
      for (let pc = 0; pc < 12; pc++) {
        const got = detectChordInKey([48 + pc, 52 + pc, 55 + pc, 58 + pc], key).chord!;
        expect({ key, pc, root: got.root }).toEqual({ key, pc, root: spellPc(pc, key, "7") });
        expect(got.root).not.toMatch(/##|bb/);
      }
    }
  });
  it("spellPc nutzt die Tonleiter, sonst geborgte Töne, sonst Nachbartöne", () => {
    expect(spellPc(6, { tonic: "G", scale: "major" })).toBe("F#");
    expect(spellPc(10, C)).toBe("Bb");
    expect(spellPc(1, C)).toBe("Db");
    expect(spellPc(1, C, "dim7")).toBe("C#");
    expect(spellPc(11, { tonic: "Gb", scale: "major" })).toBe("Cb");
  });
});

describe("detectChordInKey – Kontext und Alternativen", () => {
  // G-A-C-E: C6/G und Am7/G liegen fast gleichauf
  const notes = [43, 57, 60, 64];
  it("ohne Kontext gewinnt bei gleichem Tonvorrat m7 vor 6", () => {
    const d = detectChordInKey(notes, C);
    expect(d.chord).toMatchObject({ root: "A", quality: "m7", inversion: 3 });
    expect(d.alternatives.map(sym)).toContain("C6");
    // E-A-C-G: Am7/E statt C6/E
    const e = detectChordInKey([52, 57, 60, 67], C);
    expect(e.chord).toMatchObject({ root: "A", quality: "m7", inversion: 2 });
    expect(e.label).toEqual({ kind: "chord", symbol: "Am7/E" });
    expect(e.alternatives.map(sym)).toEqual(["C6"]);
  });
  it("Kontext kann den 6er-Akkord vorziehen", () => {
    expect(detectChordInKey(notes, C, { running: makeChord("C", "6") }).chord).toMatchObject({ root: "C", quality: "6" });
  });
  it("bevorzugt den laufenden Timeline-Akkord", () => {
    const d = detectChordInKey(notes, C, { running: makeChord("A", "m7") });
    expect(d.chord).toMatchObject({ root: "A", quality: "m7", inversion: 3 });
    expect(d.alternatives.map(sym)).toContain("C6");
  });
  it("bevorzugt den Quintfall vom Vorgänger", () => {
    expect(detectChordInKey(notes, C, { previous: makeChord("E", "7") }).chord).toMatchObject({ root: "A", quality: "m7" });
    // G7 → C (Quintfall) und G7 → Am7 (Trugschluss, „stark“) passen beide: m7 bleibt vorn, C6 als Alternative
    const g7 = detectChordInKey(notes, C, { previous: makeChord("G", "7") });
    expect(g7.chord).toMatchObject({ root: "A", quality: "m7" });
    expect(g7.alternatives.map(sym)).toContain("C6");
  });
  it("Vorgänger-Bonus ist mit Zwischenspeicher stabil (gleiches Ergebnis bei Wiederholung und über viele Tonarten)", () => {
    const first = detectChordInKey(notes, C, { previous: makeChord("G", "7") });
    for (const t of ["D", "E", "F", "G", "A", "B", "Bb", "Eb", "Ab", "Db", "Gb", "F#", "C#", "G#", "D#", "A#"]) {
      for (const scale of ["major", "minor"]) detectChordInKey(notes, { tonic: t, scale }, { previous: makeChord("G", "7") });
    }
    expect(detectChordInKey(notes, C, { previous: makeChord("G", "7") })).toEqual(first);
    // gleicher Grundton anders geschrieben, gleiche Qualität: gleicher Bonus
    expect(detectChordInKey(notes, C, { previous: makeChord("E", "7") })).toEqual(detectChordInKey(notes, C, { previous: makeChord("Fb", "7") }));
  });
  it("nennt mehrdeutige Lesarten als Alternativen (höchstens 2)", () => {
    const six = detectChordInKey([60, 64, 67, 69], C);
    expect(sym(six.chord)).toBe("C6");
    expect(six.alternatives.map((c) => [c.root, c.quality, c.inversion])).toEqual([["A", "m7", 1]]);
    const dim = detectChordInKey([60, 63, 66, 69], C);
    expect(dim.chord).toMatchObject({ root: "C", quality: "dim7" });
    expect(dim.alternatives).toHaveLength(2);
    expect(dim.alternatives.every((c) => c.quality === "dim7" && c.root !== "C")).toBe(true);
  });
  it("nennt keine Alternativen mit mehr Zusatztönen", () => {
    expect(detectChordInKey([60, 64, 67], C).alternatives).toEqual([]);
    expect(detectChordInKey([60, 64, 67, 71], C).alternatives).toEqual([]);
  });
  it("Alternativen haben eine eigene Lage, die die gespielten Töne wiedergibt", () => {
    const alt = detectChordInKey([60, 64, 67, 69], C).alternatives[0];
    expect(QUALITIES[alt.quality].intervals.length).toBe(4);
    expect(voiceChord(alt)).toEqual([60, 64, 67, 69]);
  });
});
