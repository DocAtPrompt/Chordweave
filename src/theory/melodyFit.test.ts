import { describe, expect, it } from "vitest";
import { makeChord, type Chord } from "./chords";
import { chroma, transpose } from "./notes";
import { KEY_TONICS, SCALES, type Key } from "./scales";
import {
  MELODY_ACCENT_WEIGHT, melodyFitCost, melodyFitsOver, melodyNoteFit, type MelodyAccent, type MelodyBeat, type MelodyFitContext,
} from "./melodyFit";

const C_MAJOR: Key = { tonic: "C", scale: "major" };
const C_MINOR: Key = { tonic: "C", scale: "minor" };
const ctx = (over: Partial<MelodyFitContext> = {}): MelodyFitContext => ({ key: C_MAJOR, accent: "downbeat", beats: 1, ...over });
/** MIDI in Oktave 5 aus einem Tonnamen. */
const m = (name: string) => 72 + chroma(name);

describe("melodyNoteFit – Lehrbuch-Fälle", () => {
  it("Grundton, Terz, Quinte über C = Akkordtöne", () => {
    for (const n of ["C", "E", "G"]) expect(melodyNoteFit(m(n), makeChord("C", "maj"), ctx()).kind).toBe("chordTone");
    expect(melodyNoteFit(m("E"), makeChord("C", "maj"), ctx())).toEqual({ kind: "chordTone", tone: "3" });
  });

  it("Quarte über Dur-Terz auf der Eins = Reibung (Halbton über der Terz)", () => {
    expect(melodyNoteFit(m("F"), makeChord("C", "maj"), ctx())).toEqual({
      kind: "friction", tone: "11", cause: "semitone", against: "3", weight: "downbeat",
    });
  });

  it("dieselbe Quarte als unbetonte 16tel zwischen E und G = Durchgang", () => {
    expect(melodyNoteFit(m("F"), makeChord("C", "maj"), ctx({ accent: "offbeat", beats: 0.25, prev: m("E"), next: m("G") })))
      .toEqual({ kind: "passing", tone: "11", motion: "passing" });
  });

  it("Nebenton E–F–E unbetont = Nebenton; mit Sprung = frei, nie Reibung", () => {
    const C = makeChord("C", "maj");
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "offbeat", beats: 0.5, prev: m("E"), next: m("E") }))).toMatchObject({ kind: "passing", motion: "neighbor" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "offbeat", beats: 0.5, prev: m("C"), next: m("A") }))).toMatchObject({ kind: "passing", motion: "free" });
  });

  it("unbetont, aber lang (länger als eine Zählzeit) = Reibung mit Gewicht „long“; genau eine Zählzeit nicht", () => {
    const C = makeChord("C", "maj");
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "offbeat", beats: 1.5, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "friction", weight: "long" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "offbeat", beats: 1, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "passing", motion: "passing" });
  });

  it("leichte Zählzeit: Durchgang und Nebenton bis eine Zählzeit lang; ohne Stufe „frei“, nie Reibung", () => {
    const C = makeChord("C", "maj");
    // F als Viertel auf Zählzeit 4 zwischen E und G („Alle meine Entchen“)
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 1, prev: m("E"), next: m("G") })))
      .toEqual({ kind: "passing", tone: "11", motion: "passing" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 1, prev: m("E"), next: m("E") })))
      .toMatchObject({ kind: "passing", motion: "neighbor" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 1, prev: m("C"), next: m("A") })))
      .toMatchObject({ kind: "passing", motion: "free" });
    // länger als eine Zählzeit → Reibung (lang)
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 1.5, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "friction", weight: "long" });
  });

  it("schwere Zählzeit (3 in 4/4): betonter Durchgang/Nebenton bis eine Zählzeit; lang oder nicht stufenweise reibt", () => {
    const C = makeChord("C", "maj");
    // F als Halbe auf der 3 reibt
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 2, prev: m("E"), next: m("E") })))
      .toEqual({ kind: "friction", tone: "11", cause: "semitone", against: "3", weight: "strong" });
    // F als Viertel zwischen E und G = betonter Durchgang („Ode an die Freude“), zwischen E und E = Nebenton
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 1, prev: m("E"), next: m("G") })))
      .toEqual({ kind: "passing", tone: "11", motion: "passing" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 0.5, prev: m("E"), next: m("E") })))
      .toMatchObject({ kind: "passing", motion: "neighbor" });
    // kurz, aber angesprungen bzw. abgesprungen → Reibung
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 1, prev: m("C"), next: m("A") })))
      .toMatchObject({ kind: "friction", weight: "strong" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 1, prev: m("E"), next: m("C") })))
      .toMatchObject({ kind: "friction", weight: "strong" });
    // auf der Eins bleibt auch der stufenweise kurze Ton eine Reibung
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "downbeat", beats: 1, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "friction", weight: "downbeat" });
  });

  it("Zählzeit-Länge aus dem Kontext: in 6/8 (Zählzeit = punktierte Viertel) ist eine Viertel nicht lang", () => {
    const C = makeChord("C", "maj");
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "offbeat", beats: 1, pulse: 1.5, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "passing" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 1.5, pulse: 1.5, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "passing" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 2, pulse: 1.5, prev: m("E"), next: m("G") })))
      .toMatchObject({ kind: "friction", weight: "long" });
  });

  it("chromatischer Durchgang auf unbetonter 16tel (F♯ zwischen F und G über G7) kein Fehler", () => {
    const f = melodyNoteFit(m("F#"), makeChord("G", "7"), ctx({ accent: "offbeat", beats: 0.25, prev: m("F"), next: m("G") }));
    expect(f.kind === "passing" || f.kind === "chordTone").toBe(true);
    // C♯ zwischen C und D über C-Dur: chromatisch, unbetont → Durchgang
    expect(melodyNoteFit(m("C#"), makeChord("C", "maj"), ctx({ accent: "offbeat", beats: 0.25, prev: m("C"), next: m("D") })))
      .toEqual({ kind: "passing", tone: "b9", motion: "passing" });
  });

  it("None über Dur-Septakkord (D über Cmaj7) = Spannung", () => {
    expect(melodyNoteFit(m("D"), makeChord("C", "maj7"), ctx())).toEqual({ kind: "tension", tone: "9", altered: false });
  });

  it("♭9 über der Dominante (A♭ über G7 in C) = Spannung (alteriert)", () => {
    expect(melodyNoteFit(m("Ab"), makeChord("G", "7"), ctx())).toEqual({ kind: "tension", tone: "b9", altered: true });
    expect(melodyNoteFit(m("Bb"), makeChord("G", "7"), ctx())).toMatchObject({ kind: "tension", tone: "#9" });
    expect(melodyNoteFit(m("Eb"), makeChord("G", "7"), ctx())).toMatchObject({ kind: "tension", tone: "b13" });
  });

  it("♭9 über Imaj7 (D♭ über Cmaj7) = Reibung", () => {
    expect(melodyNoteFit(m("Db"), makeChord("C", "maj7"), ctx())).toMatchObject({ kind: "friction", tone: "b9", against: "1" });
  });

  it("♭9 über einem Dur-Septakkord ohne Dominantfunktion (G♭ über F7 in C, Blues-IV7) = Reibung", () => {
    expect(melodyNoteFit(m("Gb"), makeChord("F", "7"), ctx())).toMatchObject({ kind: "friction", tone: "b9" });
  });

  it("Zwischendominante: ♭9 über A7 (V/ii in C) Spannung; ♭9 über E7 vor Am ebenso", () => {
    expect(melodyNoteFit(m("Bb"), makeChord("A", "7"), ctx())).toMatchObject({ kind: "tension", altered: true });
    expect(melodyNoteFit(m("F"), makeChord("E", "7"), ctx())).toMatchObject({ kind: "tension", tone: "b9" });
  });

  it("Quarte über der Dominante (C über G7) = Reibung; große Septime über G7 ebenso", () => {
    expect(melodyNoteFit(m("C"), makeChord("G", "7"), ctx())).toMatchObject({ kind: "friction", tone: "11", against: "3" });
    expect(melodyNoteFit(m("F#"), makeChord("G", "7"), ctx())).toMatchObject({ kind: "friction", tone: "7" });
  });

  it("11 über Moll-Septakkord (G über Dm7 in C) = Spannung, ♭13 über Am = Reibung", () => {
    expect(melodyNoteFit(m("G"), makeChord("D", "m7"), ctx())).toMatchObject({ kind: "tension", tone: "11" });
    expect(melodyNoteFit(m("F"), makeChord("A", "m"), ctx())).toMatchObject({ kind: "friction", tone: "b13", against: "5" });
  });

  it("♯11 über lydischem IV (B über Fmaj7 in C) Spannung; ♯11 über Cmaj7 in C nicht leitereigen → Reibung", () => {
    expect(melodyNoteFit(m("B"), makeChord("F", "maj7"), ctx())).toMatchObject({ kind: "tension", tone: "#11" });
    expect(melodyNoteFit(m("F#"), makeChord("C", "maj7"), ctx())).toMatchObject({ kind: "friction", tone: "#11" });
  });

  it("große Septime über C-Dreiklang in C (Farbe) = Spannung, kleine Septime nicht leitereigen = Reibung", () => {
    expect(melodyNoteFit(m("B"), makeChord("C", "maj"), ctx())).toMatchObject({ kind: "tension", tone: "7" });
    expect(melodyNoteFit(m("Bb"), makeChord("C", "maj"), ctx())).toMatchObject({ kind: "friction", tone: "b7" });
  });

  it("sus4: die Terz reibt (E über Csus4), die None nicht", () => {
    expect(melodyNoteFit(m("E"), makeChord("C", "sus4"), ctx())).toMatchObject({ kind: "friction", tone: "3" });
    expect(melodyNoteFit(m("D"), makeChord("C", "sus4"), ctx())).toMatchObject({ kind: "tension", tone: "9" });
  });

  it("Moll: Dominante aus harmonisch Moll (G7 in c-Moll) trägt ♭9 und ♭13", () => {
    expect(melodyNoteFit(m("Ab"), makeChord("G", "7"), ctx({ key: C_MINOR }))).toMatchObject({ kind: "tension", tone: "b9" });
    expect(melodyNoteFit(m("Eb"), makeChord("G", "7"), ctx({ key: C_MINOR }))).toMatchObject({ kind: "tension", tone: "b13" });
  });

  it("Slash-Bass ist Akkordton (D über C/D); eigene Töne gegen den erkannten Akkord", () => {
    expect(melodyNoteFit(m("D"), makeChord("C", "maj", { bass: "D" }), ctx())).toMatchObject({ kind: "chordTone" });
    const custom: Chord = makeChord("C", "maj", { customNotes: [57, 60, 64] }); // A C E = Am
    expect(melodyNoteFit(m("A"), custom, ctx())).toMatchObject({ kind: "chordTone", tone: "1" });
  });

  it("über den Akkordwechsel gehaltener Ton ist kein Durchgang; er zählt mit der Betonung des Akkordanfangs", () => {
    const C = makeChord("C", "maj");
    // Vorhalt auf der Eins bzw. der schweren Zählzeit: Reibung, auch kurz und mit Stufe zum nächsten Ton
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "downbeat", beats: 0.5, held: true, prev: m("F"), next: m("E") })))
      .toMatchObject({ kind: "friction", weight: "downbeat" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "strong", beats: 0.5, held: true, prev: m("F"), next: m("E") })))
      .toMatchObject({ kind: "friction", weight: "strong" });
    // leicht bzw. unbetont und kurz: keine Reibung, aber nie Durchgang/Nebenton („frei“); lang: Reibung
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 0.5, held: true, prev: m("E"), next: m("G") })))
      .toEqual({ kind: "passing", tone: "11", motion: "free" });
    expect(melodyNoteFit(m("F"), C, ctx({ accent: "light", beats: 2, held: true }))).toMatchObject({ kind: "friction", weight: "long" });
  });

  it("verminderter Dreiklang: leitereigene kleine Septime (A über B° in C) = Spannung wie Bø7, verminderte Septime in Moll ebenso", () => {
    expect(melodyNoteFit(m("A"), makeChord("B", "dim"), ctx())).toEqual({ kind: "tension", tone: "b7", altered: false });
    const harm: Key = { tonic: "A", scale: "harmonicMinor" };
    expect(melodyNoteFit(m("F"), makeChord("G#", "dim"), ctx({ key: harm }))).toEqual({ kind: "tension", tone: "bb7", altered: false });
    // nicht leitereigen bleibt Reibung (B♭ über B° in C)
    expect(melodyNoteFit(m("Bb"), makeChord("B", "dim"), ctx())).toMatchObject({ kind: "friction" });
  });

  it("Sextakkorde wie Dreiklänge: leitereigene Septime ist Spannung (B über C6 in C, B♭ über C6 in F), sonst Reibung", () => {
    expect(melodyNoteFit(m("B"), makeChord("C", "6"), ctx())).toEqual({ kind: "tension", tone: "7", altered: false });
    expect(melodyNoteFit(m("Bb"), makeChord("C", "6"), ctx())).toMatchObject({ kind: "friction", tone: "b7" });
    const F: Key = { tonic: "F", scale: "major" };
    expect(melodyNoteFit(m("Bb"), makeChord("C", "6"), ctx({ key: F }))).toMatchObject({ kind: "tension", tone: "b7" });
    expect(melodyNoteFit(m("B"), makeChord("C", "6"), ctx({ key: F }))).toMatchObject({ kind: "friction" });
    // Moll-Sextakkord: Dm6 in C (dorisch, leitereigen) trägt C als kleine Septime
    expect(melodyNoteFit(m("C"), makeChord("D", "m6"), ctx())).toMatchObject({ kind: "tension", tone: "b7" });
  });

  it("verminderter Septakkord: Ganztöne über den Akkordtönen sind Spannungen", () => {
    expect(melodyNoteFit(m("A#"), makeChord("G#", "dim7"), ctx())).toMatchObject({ kind: "tension", tone: "9" });
    expect(melodyNoteFit(m("A"), makeChord("G#", "dim7"), ctx())).toMatchObject({ kind: "friction", tone: "b9" });
  });
});

describe("melodyFitsOver – Folge", () => {
  const accentAt = (b: number): MelodyBeat => ({
    accent: b % 4 === 0 ? "downbeat" : b % 4 === 2 ? "strong" : Number.isInteger(b) ? "light" : "offbeat",
    pulse: 1,
  });
  const spans = [
    { start: 0, beats: 4, chord: makeChord("C", "maj"), key: C_MAJOR },
    { start: 4, beats: 4, chord: null, key: C_MAJOR },
    { start: 8, beats: 4, chord: makeChord("G", "7"), key: C_MAJOR },
  ];

  it("je Note und Akkord, N.C. ohne Bewertung, gehaltener Ton am neuen Akkord mit dessen Anfang", () => {
    const notes = [
      { start: 0, beats: 1, pitch: m("E") },
      { start: 1, beats: 0.25, pitch: m("F") },
      { start: 1.25, beats: 0.75, pitch: m("G") },
      { start: 5, beats: 1, pitch: m("F") }, // unter N.C.
      { start: 7, beats: 2, pitch: m("C") }, // klingt in G7 hinein
    ];
    const fits = melodyFitsOver(notes, spans, accentAt);
    expect(fits.map((f) => [f.note, f.span, f.kind])).toEqual([
      [0, 0, "chordTone"],
      [1, 0, "passing"], // F auf Zählzeit 2 (leicht, 16tel zwischen E und G) über C
      [2, 0, "chordTone"],
      [4, 2, "friction"], // C über G7 ab der Eins von Takt 3 (Vorhalt)
    ]);
    expect(fits[3]).toMatchObject({ start: 8, beats: 1, held: true, accent: "downbeat" });
  });

  it("Kosten: Eins > schwer > leicht > unbetont, Akkordton kostenlos", () => {
    const cost = (accent: MelodyAccent) => melodyFitCost({ kind: "friction", beats: 1, accent });
    expect(cost("downbeat")).toBeGreaterThan(cost("strong"));
    expect(cost("strong")).toBeGreaterThan(cost("light"));
    expect(cost("light")).toBeGreaterThan(cost("offbeat"));
    expect(Object.keys(MELODY_ACCENT_WEIGHT).sort()).toEqual(["downbeat", "light", "offbeat", "strong"]);
    expect(melodyFitCost({ kind: "chordTone", beats: 4, accent: "downbeat" })).toBe(0);
  });
});

describe("melodyNoteFit – Fuzz über Tonarten", () => {
  const majorLike = SCALES.filter((s) => ["major", "minor", "dorian", "mixolydian", "harmonicMinor"].includes(s.id));
  it("Akkordtöne leitereigener Dreiklänge sind immer Akkordtöne, die Quarte über der Dur-Terz auf der Eins reibt immer", () => {
    for (const tonic of KEY_TONICS) {
      for (const s of majorLike) {
        const key = { tonic, scale: s.id };
        const I = makeChord(tonic, s.id === "major" || s.id === "mixolydian" ? "maj" : "m");
        for (const iv of ["1P", I.quality === "maj" ? "3M" : "3m", "5P"]) {
          expect(melodyNoteFit(60 + chroma(transpose(tonic, iv)), I, ctx({ key })).kind).toBe("chordTone");
        }
        if (I.quality === "maj") {
          const f = melodyNoteFit(60 + chroma(transpose(tonic, "4P")), I, ctx({ key }));
          expect(f).toMatchObject({ kind: "friction", against: "3" });
        }
      }
    }
  });

  it("jede Tonklasse über jedem Akkord: Ergebnis gültig, betont nie „passing“, unbetont-kurz-stufenweise nie Reibung", () => {
    const qualities = ["maj", "m", "7", "maj7", "m7", "m7b5", "dim7", "sus4", "7#5", "6"] as const;
    for (const tonic of KEY_TONICS) {
      const key = { tonic, scale: "major" };
      for (const q of qualities) {
        for (let r = 0; r < 12; r += 5) {
          const chord = makeChord(transpose(tonic, ["1P", "4P", "5P"][r % 3]), q);
          for (let p = 60; p < 72; p++) {
            const strong = melodyNoteFit(p, chord, ctx({ key }));
            expect(["chordTone", "tension", "friction"]).toContain(strong.kind);
            const weak = melodyNoteFit(p, chord, ctx({ key, accent: "offbeat", beats: 0.25, prev: p - 1, next: p + 1 }));
            expect(weak.kind).not.toBe("friction");
          }
        }
      }
    }
  });

  it("transpositionsfest: gleiche Stufen in allen Dur-Tonarten ergeben dieselbe Bewertung", () => {
    const base = (tonic: string) => {
      const key = { tonic, scale: "major" };
      const V7 = makeChord(transpose(tonic, "5P"), "7");
      const IV = makeChord(transpose(tonic, "4P"), "maj7");
      return Array.from({ length: 12 }, (_, i) => [
        melodyNoteFit(60 + chroma(tonic) + i, V7, ctx({ key })).kind,
        melodyNoteFit(60 + chroma(tonic) + i, IV, ctx({ key })).kind,
      ]);
    };
    const ref = base("C");
    for (const tonic of KEY_TONICS) expect(base(tonic)).toEqual(ref);
  });
});
