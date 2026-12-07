import type { NoteEvent, ScheduledNote } from "./events";
import { planNotes } from "./schedule";

// Lauf des Players ab einer Position im Bereich (Clock-Start ab Song Position, harte Sprünge). Reine Hilfen ohne Audio:
// Startversatz, Aufteilung in ersten Durchlauf und Schleife, Position aus vergangenen Beats.

export interface RunRange {
  start: number;
  end: number;
  loop: boolean;
}

/**
 * Startversatz (Beats ab Bereichsbeginn): mit Loop auf den Bereich gefaltet, ohne Loop ab 0; liegt er ohne Loop am
 * oder hinter dem Ende, gibt es nichts zu spielen (null). Mit Loop ist ein negativer Versatz ein Vorlauf vor dem
 * Loop-Start (Clock: DAW-Position vor dem Loop), höchstens bis zum Timeline-Anfang.
 */
export function startOffset(offset: number, range: RunRange): number | null {
  const length = range.end - range.start;
  if (!(length > 0)) return null;
  const o = Number.isFinite(offset) ? offset : 0;
  if (range.loop && o < 0) return o > -1e-9 ? 0 : Math.max(-Math.max(0, range.start), o);
  if (range.loop) {
    const r = ((o % length) + length) % length;
    // Rundungsreste knapp unter der Länge zählen als Anfang.
    return length - r < 1e-9 ? 0 : r;
  }
  if (o >= length) return null;
  return Math.max(0, o);
}

export interface RunPlan {
  /** Erster (Rest-)Durchlauf ab dem Versatz, Zeiten in Sekunden ab Laufbeginn. */
  first: ScheduledNote[];
  /** Mit Loop: ganzer Bereich als Schleife, Zeiten in Sekunden ab `loopAt`; ohne Loop null. */
  loop: ScheduledNote[] | null;
  /** Beginn der Schleife in Beats ab Laufbeginn (Länge − Versatz bzw. 0). */
  loopAt: number;
  /** Dauer bis zum Ende ohne Loop in Beats (Länge − Versatz). */
  remaining: number;
}

/**
 * Plant einen Lauf ab Versatz `offset` (gültig laut startOffset): ein erster Durchlauf über den Rest des Bereichs
 * (Noten, die vor dem Versatz begonnen haben, setzen dort ein), danach mit Loop der ganze Bereich als Schleife.
 * Ohne Versatz mit Loop entfällt der erste Durchlauf (nur die Schleife ab 0).
 */
export function planRun(events: NoteEvent[], range: RunRange, offset: number, bpm: number): RunPlan {
  const length = range.end - range.start;
  const remaining = length - offset;
  const first = range.loop && offset === 0 ? [] : planNotes(events, { start: range.start + offset, end: range.end, bpm });
  const loop = range.loop ? planNotes(events, { start: range.start, end: range.end, bpm }) : null;
  return { first, loop, loopAt: range.loop && offset !== 0 ? remaining : 0, remaining };
}

/** Timeline-Position nach `elapsed` Beats eines Laufs ab `offset`. */
export function runPosition(elapsed: number, range: RunRange, offset: number): number {
  const length = range.end - range.start;
  if (!(length > 0)) return range.start;
  const b = offset + Math.max(0, elapsed);
  // Mit Loop und Vorlauf (negativer Versatz): bis zum Loop-Start linear.
  if (range.loop && b < 0) return range.start + b;
  return range.start + (range.loop ? b % length : Math.min(b, length));
}
