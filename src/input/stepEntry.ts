// Schritt-Eingabe der Melodie, rein: Einfügemarke, Längen, Rückschritt. Die Noten selbst schreibt der Store
// (`writeStep` überschreibt, nichts verschiebt sich); hier nur, wo und wie lang.
import { MELODY_GRID, type AbsNote } from "../store/melody";

/** Notenwerte der Schritt-Eingabe. */
export type StepLength = "sixteenth" | "eighth" | "quarter" | "half" | "whole";

export const STEP_LENGTHS: readonly StepLength[] = ["sixteenth", "eighth", "quarter", "half", "whole"];
export const DEFAULT_STEP_LENGTH: StepLength = "quarter";

const BEATS: Record<StepLength, number> = { sixteenth: 0.25, eighth: 0.5, quarter: 1, half: 2, whole: 4 };

/**
 * „punktiert“ wirkt bei diesem Notenwert? Eine punktierte 16tel (0,375) liegt nicht im 16tel-Raster der Melodie – dort
 * ist der Schalter wirkungslos (und in der Leiste deaktiviert).
 */
export function dottedAllowed(length: StepLength): boolean {
  return length !== "sixteenth";
}

/** Länge in Beats (Vierteln), punktiert × 1½ (nicht bei 16teln, `dottedAllowed`). */
export function stepBeats(length: StepLength, dotted: boolean): number {
  const b = BEATS[length] * (dotted && dottedAllowed(length) ? 1.5 : 1);
  return Math.max(MELODY_GRID, Math.round(b / MELODY_GRID) * MELODY_GRID);
}

/** Ein gesetzter Schritt (für den Rückschritt): Note bzw. Pause ab start; undo: er hat einen Verlaufsschritt angelegt. */
export interface Step {
  start: number;
  beats: number;
  rest: boolean;
  undo: boolean;
}

/**
 * Zustand der Schritt-Eingabe: Marke (Beats), die gesetzten Schritte (zuletzt gesetzter am Ende) und die
 * Verlaufsrevision des Projekts nach dem letzten eigenen Schritt (`historyRevision`) – weicht sie ab, hat sich der
 * Verlauf anders geändert (Rückgängig, Laden, andere Aktion) und die Schritte gelten nicht mehr.
 */
export interface StepState {
  cursor: number;
  steps: Step[];
  revision: number;
}

/** Marke aufs Raster (abgerundet, ≥ 0). */
export function snapCursor(beat: number): number {
  return Number.isFinite(beat) ? Math.max(0, Math.floor(beat / MELODY_GRID + 1e-9) * MELODY_GRID) : 0;
}

/**
 * Vorgabe der Marke: Anfang der Auswahl, sonst Ende der Melodie (Ende der letzten Note), ohne Melodie 0.
 */
export function defaultCursor(melody: readonly AbsNote[], selectionStart: number | null): number {
  if (selectionStart !== null) return snapCursor(selectionStart);
  const last = melody[melody.length - 1];
  return last ? snapCursor(last.start + last.beats) : 0;
}

/** Neue Schritt-Eingabe an der Marke (gesetzte Schritte vergessen) bei der Verlaufsrevision `revision`. */
export function startSteps(cursor: number, revision = 0): StepState {
  return { cursor: snapCursor(cursor), steps: [], revision };
}

/**
 * Nach einer Note bzw. Pause der Länge beats: Marke rückt weiter. `before`/`after` = Verlaufsrevision vor und nach dem
 * Schreiben (gleich: nichts geändert, kein Verlaufsschritt). Galten die bisherigen Schritte nicht mehr (Revision vor
 * dem Schreiben ≠ gemerkte), beginnt die Liste neu.
 */
export function advance(state: StepState, beats: number, rest: boolean, before: number, after: number): StepState {
  const steps = state.revision === before ? state.steps : [];
  return { cursor: state.cursor + beats, steps: [...steps, { start: state.cursor, beats, rest, undo: after !== before }], revision: after };
}

/**
 * Rückschritt bei der aktuellen Verlaufsrevision `revision`: gilt die Liste noch, wird der zuletzt gesetzte Schritt
 * zurückgenommen – die Marke geht an seinen Anfang, `undo` sagt, ob der Aufrufer dessen Verlaufsschritt per
 * Rückgängig zurücknimmt (Note bzw. Pause samt angelegten N.C.-Plätzen; danach die neue Revision setzen). Sonst
 * (keine Schritte bzw. fremde Änderung) geht die Marke einen Rasterschritt zurück und es wird nichts gelöscht.
 */
export function back(state: StepState, revision: number): { state: StepState; undo: boolean } {
  const last = state.revision === revision ? state.steps[state.steps.length - 1] : undefined;
  if (!last) return { state: { cursor: Math.max(0, state.cursor - MELODY_GRID), steps: [], revision }, undo: false };
  return { state: { cursor: last.start, steps: state.steps.slice(0, -1), revision }, undo: last.undo };
}

/** Oberster Ton gleichzeitig gegriffener Tasten; null ohne Töne. */
export function topNote<T extends { pitch: number }>(pressed: readonly T[]): T | null {
  return pressed.reduce<T | null>((top, n) => (!top || n.pitch > top.pitch ? n : top), null);
}
