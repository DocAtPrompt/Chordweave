import { describe, expect, it } from "vitest";
import { SCALES, buildPalette, chroma, makeChord, normalizeKey, voiceChord, type Key } from "../theory";
import { barAccidentals, keySignature, staffChord, type StaffChord } from "./staff";

const C: Key = { tonic: "C", scale: "major" };
const Bb: Key = { tonic: "Bb", scale: "major" };
const E: Key = { tonic: "E", scale: "major" };
const Eb: Key = { tonic: "Eb", scale: "major" };
const Gb: Key = { tonic: "Gb", scale: "major" };

const keys = (s: StaffChord) => ({ treble: s.treble.map((n) => n.vexKey), bass: s.bass.map((n) => n.vexKey) });

describe("staffChord – Aufteilung aufs Klaviersystem", () => {
  it("teilt am mittleren C: ab MIDI 60 Violinschlüssel, darunter Bassschlüssel", () => {
    const s = staffChord([64, 48, 59, 55, 60], C);
    expect(s.bass.map((n) => n.midi)).toEqual([48, 55, 59]);
    expect(s.treble.map((n) => n.midi)).toEqual([60, 64]);
    expect(keys(s)).toEqual({ treble: ["c/4", "e/4"], bass: ["c/3", "g/3", "b/3"] });
  });

  it("C-Dur in Oktave 4 steht ganz im Violinschlüssel, in Oktave 3 ganz im Bassschlüssel", () => {
    expect(staffChord(voiceChord(makeChord("C", "maj")), C, makeChord("C", "maj")).bass).toEqual([]);
    const low = makeChord("C", "maj", { octave: 3 });
    expect(staffChord(voiceChord(low), C, low).treble).toEqual([]);
  });

  it("liefert Name, Oktave, VexFlow-Schlüssel und Vorzeichen je Note", () => {
    const eb = makeChord("Eb", "maj");
    const [n] = staffChord([63], Bb, eb).treble;
    expect(n).toEqual({
      midi: 63, name: "Eb", letter: "E", alter: -1, octave: 4, vexKey: "eb/4", accidental: "b", keyAccidental: null,
    });
  });

  it("doppelte Töne (manche Voicings) ergeben je Tonhöhe nur einen Notenkopf", () => {
    const s = staffChord([48, 64, 60, 64, 48, 67], C);
    expect(s.bass.map((n) => n.midi)).toEqual([48]);
    expect(s.treble.map((n) => n.midi)).toEqual([60, 64, 67]);
  });

  it("leere Tonliste ergibt zwei leere Systeme", () => {
    expect(staffChord([], C)).toEqual({ treble: [], bass: [] });
  });
});

describe("staffChord – Schreibweise", () => {
  it("♭-Tonart: E♭ in B♭-Dur (mit und ohne Akkord)", () => {
    const eb = makeChord("Eb", "maj");
    expect(staffChord(voiceChord(eb), Bb, eb).treble.map((n) => n.name)).toEqual(["Eb", "G", "Bb"]);
    expect(staffChord([63, 70], Bb).treble.map((n) => n.name)).toEqual(["Eb", "Bb"]);
  });

  it("♯-Tonart: D♯ in E-Dur (mit und ohne Akkord)", () => {
    const b7 = makeChord("B", "7", { octave: 3 });
    const s = staffChord(voiceChord(b7), E, b7);
    expect([...s.bass, ...s.treble].map((n) => n.name)).toEqual(["B", "D#", "F#", "A"]);
    expect(staffChord([63], E).treble[0].name).toEqual("D#");
  });

  it("Akkordtöne gehen vor der Tonart: C(add♯11) schreibt F♯, ein einzelner Ton in C-Dur G♭", () => {
    const c = makeChord("C", "maj", { extensions: ["#11"] });
    expect(staffChord(voiceChord(c), C, c).treble.map((n) => n.name)).toEqual(["C", "E", "G", "F#"]);
    expect(staffChord([66], C).treble[0].name).toBe("Gb");
  });

  it("Slash-Bass in der Schreibweise des Akkords", () => {
    const c = makeChord("C", "maj", { bass: "Bb" });
    const s = staffChord(voiceChord(c), C, c);
    expect(s.bass.map((n) => n.vexKey)).toEqual(["bb/3"]);
  });

  it("eigene Töne werden über den angezeigten (erkannten) Akkord benannt", () => {
    const custom = makeChord("C", "maj", { customNotes: [62, 66, 69] });
    expect(staffChord([62, 66, 69], C, custom).treble.map((n) => n.name)).toEqual(["D", "F#", "A"]);
  });

  it("Doppelvorzeichen im Akkord werden vereinfacht (E♭°7: B𝄫 → A, D𝄫 → C)", () => {
    const dim = makeChord("Eb", "dim7");
    const s = staffChord(voiceChord(dim), { tonic: "Bb", scale: "minor" }, dim);
    expect(s.treble.map((n) => n.name)).toEqual(["Eb", "Gb", "A", "C"]);
  });

  it("C♭ zählt zur Oktave der Notenposition (C♭5 = MIDI 71)", () => {
    const abm = makeChord("Ab", "m");
    const s = staffChord(voiceChord(abm), Gb, abm);
    expect(s.treble.map((n) => n.vexKey)).toEqual(["ab/4", "cb/5", "eb/5"]);
    expect(staffChord([59], Gb, abm).bass[0].vexKey).toBe("cb/4");
  });
});

describe("staffChord – Vorzeichen", () => {
  it("Inspektor: jede alterierte Note trägt ihr Vorzeichen, Stammtöne keines", () => {
    const b7 = makeChord("B", "7", { octave: 3 });
    const s = staffChord(voiceChord(b7), E, b7);
    expect([...s.bass, ...s.treble].map((n) => n.accidental)).toEqual([null, "#", "#", null]);
  });

  it("Leadsheet: relativ zur Vorzeichnung nur Abweichungen", () => {
    const b7 = makeChord("B", "7", { octave: 3 });
    const s = staffChord(voiceChord(b7), E, b7);
    expect([...s.bass, ...s.treble].map((n) => n.keyAccidental)).toEqual([null, null, null, null]);
    const d7 = makeChord("D", "7");
    expect(staffChord(voiceChord(d7), Bb, d7).treble.map((n) => n.keyAccidental)).toEqual([null, "#", null, null]);
  });

  it("Auflösungszeichen: E in Es-Dur bekommt „n“ (nur relativ zur Vorzeichnung)", () => {
    const c = makeChord("C", "maj");
    const s = staffChord(voiceChord(c), Eb, c);
    expect(s.treble.map((n) => n.keyAccidental)).toEqual([null, "n", null]);
    expect(s.treble.map((n) => n.accidental)).toEqual([null, null, null]);
  });

  it("Skala ohne Vorzeichnung: relativ = explizit", () => {
    const key: Key = { tonic: "A", scale: "harmonicMinor" };
    const e7 = makeChord("E", "7");
    const s = staffChord(voiceChord(e7), key, e7);
    expect(s.treble.map((n) => n.keyAccidental)).toEqual(s.treble.map((n) => n.accidental));
    expect(s.treble.map((n) => n.accidental)).toEqual([null, "#", null, null]);
  });

  it("gleiche Notenposition mit verschiedenen Vorzeichen: beide explizit (E♭ + E → „n“)", () => {
    const s = staffChord([63, 64], C);
    expect(s.treble.map((n) => [n.vexKey, n.accidental])).toEqual([["eb/4", "b"], ["e/4", "n"]]);
  });
});

describe("barAccidentals – Vorzeichen im Takt", () => {
  const d7 = makeChord("D", "7");
  const f = makeChord("F", "maj");
  const sd = staffChord(voiceChord(d7), C, d7);
  const sf = staffChord(voiceChord(f), C, f);

  it("ein Vorzeichen gilt bis zum Taktende: F nach F♯ bekommt „n“, F♯ danach wieder „#“", () => {
    const [a, b, c] = barAccidentals([sd, sf, sd], C);
    expect(a.treble.map((n) => n.keyAccidental)).toEqual([null, "#", null, null]);
    expect(b.treble.map((n) => n.keyAccidental)).toEqual(["n", null, null]);
    expect(c.treble.map((n) => n.keyAccidental)).toEqual([null, "#", null, null]);
  });

  it("wiederholtes F♯ im selben Takt ohne neues Vorzeichen", () => {
    const [, b] = barAccidentals([sd, sd], C);
    expect(b.treble.map((n) => n.keyAccidental)).toEqual([null, null, null, null]);
  });

  it("übergebundene Noten tragen kein Vorzeichen und setzen den Taktzustand nicht", () => {
    const [a, b] = barAccidentals([sd, sd], C, [true, false]);
    expect(a.treble.map((n) => n.keyAccidental)).toEqual([null, null, null, null]);
    expect(b.treble.map((n) => n.keyAccidental)).toEqual([null, "#", null, null]);
  });

  it("verändert die Eingabe nicht und lässt die expliziten Vorzeichen stehen", () => {
    const [, b] = barAccidentals([sd, sf], C);
    expect(sf.treble[0].keyAccidental).toBeNull();
    expect(b.treble[0].accidental).toBeNull();
  });
});

describe("keySignature", () => {
  it("Dur: Vorzeichen der Tonleiter in Notationsreihenfolge", () => {
    expect(keySignature(C)).toEqual({ vexKey: "C", count: 0, accidentals: [] });
    expect(keySignature(Bb)).toEqual({ vexKey: "Bb", count: -2, accidentals: ["Bb", "Eb"] });
    expect(keySignature(E)).toEqual({ vexKey: "E", count: 4, accidentals: ["F#", "C#", "G#", "D#"] });
    expect(keySignature({ tonic: "C#", scale: "major" })?.count).toBe(7);
    expect(keySignature({ tonic: "Cb", scale: "major" })?.count).toBe(-7);
  });

  it("Moll und Kirchentonarten: Vorzeichen der zugehörigen Durtonleiter", () => {
    const sig = (tonic: string, scale: string) => keySignature({ tonic, scale })?.vexKey;
    expect(sig("A", "minor")).toBe("C");
    expect(sig("F#", "minor")).toBe("A");
    expect(sig("Eb", "minor")).toBe("Gb");
    expect(sig("D", "dorian")).toBe("C");
    expect(sig("E", "phrygian")).toBe("C");
    expect(sig("Bb", "lydian")).toBe("F");
    expect(sig("A", "mixolydian")).toBe("D");
    expect(sig("B", "locrian")).toBe("C");
    expect(sig("G#", "dorian")).toBe("F#");
  });

  it("andere Skalen und Tonarten mit mehr als sieben Vorzeichen: keine Vorzeichnung", () => {
    expect(keySignature({ tonic: "A", scale: "harmonicMinor" })).toBeNull();
    expect(keySignature({ tonic: "C", scale: "melodicMinor" })).toBeNull();
    expect(keySignature({ tonic: "C", scale: "wholeTone" })).toBeNull();
    expect(keySignature({ tonic: "A#", scale: "dorian" })).toBeNull();
  });
});

describe("staffChord – Fuzz über alle Palettenakkorde und Tonarten", () => {
  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const LETTERS = "CDEFGAB";

  it("jede Note: Name passt zur Tonhöhe, Oktave zur Position, kein Doppelvorzeichen, Vorzeichen konsistent", () => {
    let count = 0;
    for (const tonic of TONICS) {
      for (const scale of SCALES.map((s) => s.id)) {
        const key = normalizeKey({ tonic, scale });
        const sig = keySignature(key);
        for (const sevenths of [false, true]) {
          for (const row of buildPalette(key, sevenths)) {
            for (const { chord } of row.entries) {
              const notes = voiceChord(chord);
              const s = staffChord(notes, key, chord);
              const all = [...s.bass, ...s.treble];
              expect(all.map((n) => n.midi)).toEqual([...notes].sort((a, b) => a - b));
              for (const n of all) {
                count++;
                expect(chroma(n.name)).toBe(n.midi % 12);
                expect(n.name).not.toMatch(/##|bb/);
                expect(n.midi >= 60 ? s.treble : s.bass).toContain(n);
                // Notenposition: Stammton + Oktave ergibt die Tonhöhe bis auf die Alteration
                expect(12 * (n.octave + 1) + [0, 2, 4, 5, 7, 9, 11][LETTERS.indexOf(n.letter)] + n.alter).toBe(n.midi);
                if (!sig) expect(n.keyAccidental).toBe(n.accidental);
              }
            }
          }
        }
      }
    }
    expect(count).toBeGreaterThan(10000);
  }, 30_000);
});
