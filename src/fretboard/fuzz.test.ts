import { describe, expect, it } from "vitest";
import { chordIntervals, chordSymbol, makeChord, QUALITY_ORDER, type Chord, type Extension } from "../theory/chords";
import { chroma, semitones, transpose } from "../theory/notes";
import { buildPalette } from "../theory/palette";
import { normalizeKey, SCALES } from "../theory/scales";
import { findGrips, gripMatches } from "./find";
import { gripId, gripNotes } from "./grip";
import { GUITAR, UKULELE, type Instrument } from "./instruments";

const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

/** Unabhängige Prüfung der Anforderungen an einen Griff (absichtlich nicht über den Modul-Code). */
function checkGrip(chord: Chord, inst: Instrument, frets: readonly (number | null)[], omitted: readonly Extension[]): string | null {
  const notes = gripNotes({ frets }, inst);
  const pcs = new Set(notes.map((n) => n % 12));
  const root = chroma(chord.root);
  const kept = { ...chord, extensions: chord.extensions.filter((e) => !omitted.includes(e)) };
  const chordPcs = new Set(chordIntervals(kept).map((i) => (root + semitones(i)) % 12));
  const allowed = new Set(chordPcs);
  if (chord.bass) allowed.add(chroma(chord.bass));
  for (const pc of pcs) if (!allowed.has(pc)) return `fremder Ton ${pc}`;
  const rootOptional = !inst.requireBass && chordPcs.size >= 5;
  for (const i of chordIntervals(kept)) {
    if (i === "5P" || (i === "1P" && rootOptional)) continue;
    if (!pcs.has((root + semitones(i)) % 12)) return `Pflichtton ${i} fehlt`;
  }
  if (inst.requireBass) {
    const bass = chroma(chord.bass ?? chord.root);
    if (notes[0] % 12 !== bass) return "falscher Bass";
  }
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > 3) return "Spannweite";
  if (notes.length < 3) return "zu wenige Saiten";
  return null;
}

function check(chords: Iterable<Chord>, label: string) {
  const failures: string[] = [];
  const empty: string[] = [];
  let count = 0;
  for (const c of chords) {
    for (const inst of [GUITAR, UKULELE]) {
      count++;
      const r = findGrips(c, inst);
      if (r.grips.length === 0) empty.push(`${inst.id} ${chordSymbol(c)}`);
      expect(r.grips.length).toBeLessThanOrEqual(12);
      expect(r.noBass).toBe(!!c.bass && inst.id === "ukulele");
      for (const g of r.grips) {
        const why = checkGrip(c, inst, g.frets, r.omitted);
        const used = g.fingers.filter((f) => f !== null);
        const fingers = new Set(used).size;
        if (why || !gripMatches(g, c, inst) || fingers > 4 || Math.max(0, ...(used as number[])) > 4) {
          failures.push(`${inst.id} ${chordSymbol(c)} ${gripId(g)}: ${why ?? "gripMatches/Finger"}`);
        }
        // Finger nur auf gegriffenen Saiten, Barré-Saiten mit Finger 1
        g.frets.forEach((f, s) => expect(g.fingers[s] === null).toBe(f === null || f === 0));
        if (g.barre) for (let s = g.barre.from; s <= g.barre.to; s++) expect(g.frets[s]).toBeGreaterThanOrEqual(g.barre.fret);
      }
    }
  }
  return { failures, empty, count, label };
}

describe("Fuzz: Griffe für alle Palettenakkorde", () => {
  it("alle Grundtöne × alle Skalen, Dreiklänge und Septakkorde: jeder Griff erfüllt die Anforderungen", () => {
    const chords = new Map<string, Chord>();
    for (const tonic of TONICS) {
      for (const scale of SCALES) {
        for (const sevenths of [false, true]) {
          for (const row of buildPalette(normalizeKey({ tonic, scale: scale.id }), sevenths)) {
            for (const e of row.entries) chords.set(chordSymbol(e.chord), e.chord);
          }
        }
      }
    }
    const r = check(chords.values(), "Palette");
    expect(r.failures).toEqual([]);
    // Palettenakkorde haben keine Optionen → immer ein Griff
    expect(r.empty).toEqual([]);
    expect(chords.size).toBeGreaterThan(200);
  }, 30_000);

  it("alle Qualitäten × 12 Grundtöne mit Optionen und Slash-Bass: Griff oder sauberer Rückfall", () => {
    const extSets: Extension[][] = [
      [], ["9"], ["b9"], ["#9"], ["11"], ["#11"], ["13"], ["b13"], ["9", "13"], ["b9", "b13"], ["9", "#11"],
      ["b9", "#9"], ["9", "11", "13"], ["b9", "#11", "13"], ["b9", "#9", "#11", "b13"],
    ];
    const roots = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    const chords: Chord[] = [];
    for (const root of roots) {
      for (const quality of QUALITY_ORDER) {
        for (const extensions of extSets) chords.push(makeChord(root, quality, { extensions }));
        // Slash: Quinte, Terz-Umkehrung und ein akkordfremder Ton (große Sekunde) im Bass
        for (const iv of ["5P", "3M", "2M", "7m"]) chords.push(makeChord(root, quality, { bass: transpose(root, iv) }));
        chords.push(makeChord(root, quality, { extensions: ["9"], bass: transpose(root, "5P") }));
      }
    }
    const r = check(chords, "Optionen");
    expect(r.failures).toEqual([]);
    // Ohne Optionen gibt es immer einen Griff
    const plainEmpty = r.empty.filter((e) => !/[(9]|11|13/.test(e.split(" ")[1].replace(/\/.*/, "")));
    expect(plainEmpty).toEqual([]);
    console.log(`Fuzz Optionen: ${r.count} Fälle, ohne Griff: ${r.empty.length}`, r.empty.slice(0, 20));
  }, 120_000);

  it("Rückfall-Hinweis nur mit Optionen, die der Akkord hat", () => {
    const c = makeChord("Eb", "7", { extensions: ["b9", "#9", "#11", "b13"] });
    for (const inst of [GUITAR, UKULELE]) {
      const r = findGrips(c, inst);
      for (const e of r.omitted) expect(c.extensions).toContain(e);
    }
  });
});
