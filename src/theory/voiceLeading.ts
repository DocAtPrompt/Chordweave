import type { Chord } from "./chords";
import { QUALITIES } from "./chords";
import { INVERTIBLE_VOICINGS, voiceChord } from "./voicing";

export interface Range {
  low: number;
  high: number;
}

export const DEFAULT_RANGE: Range = { low: 45, high: 84 };

const PARALLEL_PENALTY = 6;
const VOICE_COUNT_PENALTY = 2;

export function voiceLeadingCost(prev: number[], next: number[]): number {
  const n = Math.min(prev.length, next.length);
  const a = [...prev].sort((x, y) => x - y).slice(-n);
  const b = [...next].sort((x, y) => x - y).slice(-n);
  let cost = Math.abs(prev.length - next.length) * VOICE_COUNT_PENALTY;
  for (let i = 0; i < n; i++) cost += Math.abs(a[i] - b[i]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const before = (a[j] - a[i]) % 12;
      const after = (b[j] - b[i]) % 12;
      const moved = a[i] !== b[i];
      if (moved && before === after && (before === 0 || before === 7)) cost += PARALLEL_PENALTY;
    }
  }
  return cost;
}

export function voiceLead(prev: number[], chord: Chord, range: Range = DEFAULT_RANGE): Chord {
  if (!prev.length || chord.customNotes?.length) return chord;
  const inversions = INVERTIBLE_VOICINGS.includes(chord.voicing) ? QUALITIES[chord.quality].intervals.length : 1;
  // Bewertung: zuerst Bereichsverletzung (Halbtöne unter low + über high), dann Stimmführungskosten
  let best = chord;
  let bestViolation = Infinity;
  let bestCost = Infinity;
  for (let octave = 2; octave <= 6; octave++) {
    for (let inversion = 0; inversion < inversions; inversion++) {
      const candidate = { ...chord, octave, inversion };
      const notes = voiceChord(candidate);
      const violation = Math.max(0, range.low - notes[0]) + Math.max(0, notes[notes.length - 1] - range.high);
      const cost = voiceLeadingCost(prev, notes);
      if (violation < bestViolation || (violation === bestViolation && cost < bestCost)) {
        bestViolation = violation;
        bestCost = cost;
        best = candidate;
      }
    }
  }
  return best;
}

/**
 * Alte Stimmführung (wechselt die Umkehrung und damit den Bass) – bleibt für Projekte in der alten Darstellung
 * (`legacyVoicing`) und bestehende Aufrufer. Neue Darstellung: `leadStep`/`leadSequence` (leadEngine.ts).
 */
export const voiceLeadLegacy = voiceLead;
