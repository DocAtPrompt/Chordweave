import { QUALITIES, makeChord, type Chord, type Quality } from "./chords";
import { chroma, semitones } from "./notes";
import { getScale, scaleNotes, type Key } from "./scales";

const SEVENTH_PREF: Quality[] = ["maj7", "7", "m7", "m7b5", "dim7", "mMaj7", "maj7#5", "7#5"];
const TRIAD_PREF: Quality[] = ["maj", "m", "dim", "aug", "sus4", "sus2"];

function qualityFromSemis(semis: number[], candidates: Quality[]): Quality | null {
  const key = semis.join(",");
  return candidates.find((q) => QUALITIES[q].intervals.map(semitones).join(",") === key) ?? null;
}

function fitsScale(root: string, q: Quality, pcs: ReadonlySet<number>): boolean {
  const r = chroma(root);
  return QUALITIES[q].intervals.every((i) => pcs.has((r + semitones(i)) % 12));
}

const cache = new Map<string, readonly Chord[]>();

/** Intern: gecachte Akkorde – nicht verändern! Aufrufer außerhalb der Theorie nutzen diatonicChords(). */
export function diatonicChordsShared(key: Key, sevenths: boolean): readonly Chord[] {
  const id = `${key.tonic}|${key.scale}|${sevenths}`;
  let chords = cache.get(id);
  if (!chords) {
    chords = computeDiatonicChords(key, sevenths);
    cache.set(id, chords);
  }
  return chords;
}

export function diatonicChords(key: Key, sevenths: boolean): Chord[] {
  return diatonicChordsShared(key, sevenths).map((c) => ({ ...c, extensions: [...c.extensions] }));
}

function computeDiatonicChords(key: Key, sevenths: boolean): Chord[] {
  const notes = scaleNotes(key);
  const pcs = new Set(notes.map(chroma));
  const n = notes.length;
  const heptatonic = getScale(key.scale).intervals.length === 7;
  const result: Chord[] = [];
  notes.forEach((root, i) => {
    let quality: Quality | null = null;
    if (heptatonic) {
      const size = sevenths ? 4 : 3;
      const semis = Array.from({ length: size }, (_, k) => {
        const pc = chroma(notes[(i + 2 * k) % n]);
        return (pc - chroma(root) + 12) % 12;
      });
      quality = qualityFromSemis(semis, sevenths ? SEVENTH_PREF : TRIAD_PREF);
      if (!quality && sevenths) quality = qualityFromSemis(semis.slice(0, 3), TRIAD_PREF);
    }
    if (!quality) {
      const prefs = sevenths ? [...SEVENTH_PREF, ...TRIAD_PREF] : TRIAD_PREF;
      quality = prefs.find((q) => fitsScale(root, q, pcs)) ?? null;
    }
    if (quality) result.push(makeChord(root, quality));
  });
  return result;
}
