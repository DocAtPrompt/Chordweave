import type { Chord } from "../theory";
import { barBeats, pulses, splitBar, type Meter } from "../meter";

/** Rasterwahl der Aufnahme: Achtel, Zählzeit, ½ Takt, Takt (Punkte über recGrid). */
export type GridChoice = "eighth" | "beat" | "half" | "bar";

/** Aufnahme-Raster: Rasterpunkte je Takt (aufsteigend ab 0) in Takten fester Länge (Beats ab Aufnahmebeginn). */
export interface RecGrid {
  bar: number;
  offsets: number[];
}

/**
 * Raster der Taktart am Anfügeort: Achtel; Zählzeit (x/4 jede Viertel, x/8 die Gruppenanfänge); ½ Takt an der Teilung
 * nach Zählzeiten (`splitBar`, erste Hälfte aufgerundet: 3/4 → 0 und 2); Takt.
 */
export function recGrid(choice: GridChoice, meter: Meter): RecGrid {
  const bar = barBeats(meter);
  if (choice === "bar") return { bar, offsets: [0] };
  if (choice === "half") return { bar, offsets: [0, splitBar(meter, 2)[0]] };
  if (choice === "beat") return { bar, offsets: pulses(meter) };
  return { bar, offsets: Array.from({ length: Math.round(bar * 2) }, (_, i) => i / 2) };
}

const EPS = 1e-9;

/** Größter Rasterpunkt ≤ x. */
export function floorPoint(g: RecGrid, x: number): number {
  const b = Math.floor(x / g.bar + EPS) * g.bar;
  let out = b;
  for (const o of g.offsets) if (b + o <= x + EPS) out = b + o;
  return out;
}

/** Kleinster Rasterpunkt > x. */
export function nextPoint(g: RecGrid, x: number): number {
  const b = Math.floor(x / g.bar + EPS) * g.bar;
  for (const o of g.offsets) if (b + o > x + EPS) return b + o;
  return b + g.bar;
}

/** Nächster Rasterpunkt (bei Gleichstand der spätere). */
export function nearestPoint(g: RecGrid, x: number): number {
  const lo = floorPoint(g, x);
  const hi = nextPoint(g, lo);
  return x - lo < hi - x - EPS ? lo : hi;
}

/** Kleinster Rasterpunkt ≥ x. */
export function ceilPoint(g: RecGrid, x: number): number {
  const lo = floorPoint(g, x);
  return lo >= x - EPS ? lo : nextPoint(g, lo);
}

/** Stabiler Akkordwechsel während der Aufnahme; beat relativ zum Aufnahmebeginn, < 0 im Vorzähler. */
export interface RecEvent {
  beat: number;
  chord: Chord;
  /** Gespielte Töne (Stimmführung: der gespielte Bass und die Lage bleiben beim Übernehmen). */
  notes?: number[];
}

export interface RecOptions {
  /** Höchstlänge eines Akkords (Grenze der Projektdatei). */
  maxBeats: number;
  /** Beim Start der Aufnahme bereits gehaltener Akkord: gilt ab Beat 0, spätere Ereignisse dort gewinnen. */
  initial?: Chord | null;
  /** Gespielte Töne des gehaltenen Akkords. */
  initialNotes?: number[];
}

/** Stopp bis zu ⅛ Viertel nach einem Rasterpunkt zählt noch zum vorigen Schritt (Reaktionszeit beim Stoppen). */
export const STOP_TOLERANCE = 1 / 8;

const copy = (c: Chord): Chord => ({
  ...c,
  extensions: [...c.extensions],
  ...(c.customNotes ? { customNotes: [...c.customNotes] } : {}),
});

/**
 * Aufnahme-Ereignisse → Akkorde und Längen im Raster: Ereignisse auf den nächsten Rasterpunkt runden (Vorzähler → 0),
 * bei gleichem Rasterpunkt gewinnt das spätere, Länge bis zum nächsten Ereignis; der letzte Akkord reicht bis zum
 * Rasterpunkt nach dem Stopp (Toleranz ⅛ Viertel, mindestens bis zum nächsten Rasterpunkt, höchstens ein Takt nach
 * seinem Ereignis). Jede Länge höchstens maxBeats. Die Folge beginnt beim ersten Ereignis.
 */
export function finishRecording(
  events: RecEvent[],
  stopBeat: number,
  grid: RecGrid,
  opts: RecOptions,
): { chords: Chord[]; beats: number[]; played: (number[] | undefined)[] } {
  const all: RecEvent[] = opts.initial ? [{ beat: -Infinity, chord: opts.initial, notes: opts.initialNotes }, ...events] : events;
  const sorted = all.map((e, i) => ({ e, i })).sort((a, b) => a.e.beat - b.e.beat || a.i - b.i);
  const points: { at: number; chord: Chord; notes?: number[] }[] = [];
  for (const { e } of sorted) {
    const at = Number.isFinite(e.beat) ? Math.max(0, nearestPoint(grid, e.beat)) : 0;
    const last = points[points.length - 1];
    if (last && last.at === at) {
      last.chord = e.chord;
      last.notes = e.notes;
    } else points.push({ at, chord: e.chord, notes: e.notes });
  }
  if (!points.length) return { chords: [], beats: [], played: [] };
  const end = ceilPoint(grid, Math.max(0, stopBeat - STOP_TOLERANCE));
  const beats = points.map((p, i) => {
    const len = i + 1 < points.length ? points[i + 1].at - p.at : Math.max(Math.min(end - p.at, grid.bar), nextPoint(grid, p.at) - p.at);
    return Math.min(len, opts.maxBeats);
  });
  return { chords: points.map((p) => copy(p.chord)), beats, played: points.map((p) => (p.notes ? [...p.notes] : undefined)) };
}
