// Grenzen beim Übernehmen einer Melodie-Aufnahme bzw. eines Schritts, rein: statt den Mitschnitt still zu verwerfen, so
// viel wie möglich übernehmen und die Ursache nennen.
import type { Meter } from "../meter";
import { MAX_NOTES, absoluteNotes, cleanNotes, type AbsNote } from "./melody";
import { ncPlacesTo, type TimelineItem } from "./progression";

/** Übernehmbarer Teil: ersetzter Zeitraum [start, end) und die neuen Noten darin; `cut` = Grund einer Kürzung. */
export interface ClampedTake {
  end: number;
  notes: AbsNote[];
  /** null: vollständig; "items": zu viele Elemente (N.C.-Plätze hinter dem Ende); "notes": zu viele Noten. */
  cut: null | "items" | "notes";
}

const EPS = 1e-9;

/**
 * Melodie des Zeitraums [start, end) ersetzen, gekürzt auf die Grenzen: Würden die N.C.-Plätze hinter dem Ende der
 * Folge mehr als `maxItems` Elemente ergeben, endet der Zeitraum am Ende des letzten möglichen Elements (Noten dahinter
 * entfallen); hätte die Melodie mehr als `maxNotes` Noten, entfallen die letzten neuen Noten (der Zeitraum bleibt –
 * vorhandene Noten darin werden wie bei der Aufnahme ersetzt und zählen nicht). Bei beiden Kürzungen nennt `cut` die
 * zweite (sie bestimmt das Ergebnis). Ohne Kürzung unverändert (`replaceMelodyRange` mit denselben Argumenten).
 */
export function clampMelodyTake(
  items: TimelineItem[], startMeter: Meter, start: number, end: number, notes: readonly AbsNote[],
  maxItems: number, maxNotes = MAX_NOTES,
): ClampedTake {
  const from = Math.max(0, start);
  if (!(end > from)) return { end, notes: [...notes], cut: null };
  let cut: ClampedTake["cut"] = null;
  let until = end;
  const covered = ncPlacesTo(items, startMeter, end);
  if (covered.length > maxItems) {
    const allowed = covered.slice(0, maxItems).reduce((t, i) => t + i.beats, 0);
    until = Math.min(end, allowed);
    cut = "items";
    if (!(until > from + EPS)) return { end: until, notes: [], cut };
  }
  const fresh = cleanNotes(notes).filter((n) => n.start >= from - EPS && n.start < until - EPS).sort((a, b) => a.start - b.start);
  const outside = absoluteNotes(items).filter((n) => n.start < from - EPS || n.start >= until - EPS).length;
  const room = Math.max(0, maxNotes - outside);
  // unverändert weitergeben, wenn nichts entfällt (gleiche Noten wie der Aufrufer, nur im gekürzten Zeitraum)
  const inRange = cut === null ? [...notes] : notes.filter((n) => n.start < until - EPS);
  if (fresh.length <= room) return { end: until, notes: inRange, cut };
  return { end: until, notes: fresh.slice(0, room), cut: "notes" };
}
