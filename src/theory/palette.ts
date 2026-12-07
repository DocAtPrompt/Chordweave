import { analyze, borrowSources, fitsKey, type Analysis } from "./analysis";
import { chordSymbol, makeChord, type Chord } from "./chords";
import { diatonicChords } from "./diatonic";
import { functionOf } from "./functions";
import { pcDistance, transpose } from "./notes";
import { type Key } from "./scales";

/** Zeile der Palette (Name: i18n `palette.rows.<id>`). */
export type PaletteRowId = "T" | "S" | "D" | "secondary" | "borrowed" | "subs";
export const PALETTE_ROWS: readonly PaletteRowId[] = ["T", "S", "D", "secondary", "borrowed", "subs"];

export interface PaletteEntry {
  chord: Chord;
  analysis: Analysis;
}

export interface PaletteRow {
  id: PaletteRowId;
  entries: PaletteEntry[];
}

const BORROWED_LIMIT = 10;

function dedupe(chords: Chord[]): Chord[] {
  const seen = new Set<string>();
  return chords.filter((c) => {
    const s = chordSymbol(c);
    if (seen.has(s)) return false;
    seen.add(s);
    return true;
  });
}

export function buildPalette(key: Key, sevenths: boolean): PaletteRow[] {
  const entry = (chord: Chord): PaletteEntry => ({ chord, analysis: analyze(chord, key) });
  const diatonic = diatonicChords(key, sevenths);
  const triads = diatonicChords(key, false);
  const byFunc = (f: "T" | "S" | "D") =>
    diatonic.filter((c) => functionOf(pcDistance(key.tonic, c.root), key) === f).map(entry);

  const targets = triads.filter(
    (t) => pcDistance(key.tonic, t.root) !== 0 && (t.quality === "maj" || t.quality === "m"),
  );
  const secondary = dedupe(
    targets
      .map((t) => makeChord(transpose(t.root, "5P"), sevenths ? "7" : "maj"))
      .filter((c) => !fitsKey(c, key)),
  );

  // Tritonus-Substitute nur für I, ii und V (sonst z. B. Backdoor-B♭7 statt „subV7/vi“)
  const subTargets = targets.filter((t) => [2, 7].includes(pcDistance(key.tonic, t.root)));
  const subs = dedupe(
    [
      makeChord(transpose(key.tonic, "2m"), "7"),
      ...subTargets.map((t) => makeChord(transpose(t.root, "2m"), "7")),
      makeChord(transpose(key.tonic, "2m"), "maj"),
    ].filter((c) => !fitsKey(c, key)),
  );

  // Moll: Dominante und vii° aus harmonisch Moll gehören zur D-Zeile
  const minorDominants =
    key.scale === "minor"
      ? [
          makeChord(transpose(key.tonic, "5P"), sevenths ? "7" : "maj"),
          makeChord(transpose(key.tonic, "7M"), sevenths ? "dim7" : "dim"),
        ]
      : [];

  const known = new Set([...diatonic, ...secondary, ...subs, ...minorDominants].map(chordSymbol));
  const borrowed = dedupe(
    borrowSources(key)
      .filter((s) => s !== key.scale)
      .flatMap((scale) => diatonicChords({ tonic: key.tonic, scale }, sevenths))
      .filter((c) => !fitsKey(c, key) && !known.has(chordSymbol(c))),
  )
    .map(entry)
    .filter((e) => e.analysis.category === "borrowed")
    .slice(0, BORROWED_LIMIT);

  const rows: PaletteRow[] = [
    { id: "T", entries: byFunc("T") },
    { id: "S", entries: byFunc("S") },
    { id: "D", entries: [...byFunc("D"), ...minorDominants.map(entry)] },
    { id: "secondary", entries: secondary.map(entry) },
    { id: "borrowed", entries: borrowed },
    { id: "subs", entries: subs.map(entry) },
  ];
  return rows.filter((r) => r.entries.length > 0);
}
