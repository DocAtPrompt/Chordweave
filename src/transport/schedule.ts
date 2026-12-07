import { beatsToSeconds, clipEvents, toScheduled, type NoteEvent, type ScheduledNote } from "./events";

export interface PlanOptions {
  start: number;
  end: number;
  bpm: number;
  /** Anzahl hintereinander gesetzter Durchläufe des Bereichs (Export). */
  repeats?: number;
}

/** Schneidet auf den Bereich zu, wiederholt ihn und rechnet in Sekunden ab Bereichsbeginn um. */
export function planNotes(events: NoteEvent[], opts: PlanOptions): ScheduledNote[] {
  const length = opts.end - opts.start;
  if (length <= 0) return [];
  const clipped = clipEvents(events, opts.start, opts.end);
  const repeats = Math.max(1, Math.floor(opts.repeats ?? 1));
  const repeated = Array.from({ length: repeats }, (_, r) => clipped.map((e) => ({ ...e, time: e.time + r * length }))).flat();
  return toScheduled(repeated).map((e) => ({ ...e, time: beatsToSeconds(e.time, opts.bpm) }));
}

/** Dauer des geplanten Bereichs in Sekunden. */
export function planDuration(opts: PlanOptions): number {
  return beatsToSeconds((opts.end - opts.start) * Math.max(1, Math.floor(opts.repeats ?? 1)), opts.bpm);
}
