import { analyze, type Analysis } from "./analysis";
import { makeChord, type Chord, type Quality } from "./chords";
import { functionOf, type HarmonicFunction } from "./functions";
import { pcDistance, transpose } from "./notes";
import type { Key } from "./scales";

export type CircleRing = "major" | "minor" | "dim";

export interface CircleField {
  ring: CircleRing;
  /** Position im Uhrzeigersinn, 0 = oben (C). */
  index: number;
  chord: Chord;
  analysis: Analysis;
  /** Funktion nur für leitereigene Akkorde. */
  func: HarmonicFunction | null;
}

/** Dur-Grundtöne im Quintenzirkel, C oben, im Uhrzeigersinn Quinten aufwärts. */
export const CIRCLE_MAJOR = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];

export const CIRCLE_RINGS: CircleRing[] = ["major", "minor", "dim"];

const QUALITY: Record<CircleRing, [Quality, Quality]> = {
  major: ["maj", "maj7"],
  minor: ["m", "m7"],
  dim: ["dim", "m7b5"],
};

/** Parallele (Moll) und Leittonakkord (vermindert) zur Dur-Tonart an der Position. */
function rootOf(ring: CircleRing, index: number): string {
  const major = CIRCLE_MAJOR[index];
  if (ring === "major") return major;
  return transpose(major, ring === "minor" ? "6M" : "7M");
}

/** Alle 36 Felder (Dur, Moll, vermindert je 12), gefärbt relativ zur Tonart. */
export function buildCircle(key: Key, sevenths: boolean): CircleField[] {
  return CIRCLE_RINGS.flatMap((ring) =>
    CIRCLE_MAJOR.map((_, index) => {
      const chord = makeChord(rootOf(ring, index), QUALITY[ring][sevenths ? 1 : 0]);
      const analysis = analyze(chord, key);
      const func = analysis.category === "diatonic" ? functionOf(pcDistance(key.tonic, chord.root), key) : null;
      return { ring, index, chord, analysis, func };
    }),
  );
}

/** Tonart, die ein Feld repräsentiert; verminderte Felder haben keine. */
export function circleKey(field: Pick<CircleField, "ring" | "chord">): Key | null {
  if (field.ring === "dim") return null;
  return { tonic: field.chord.root, scale: field.ring === "major" ? "major" : "minor" };
}
