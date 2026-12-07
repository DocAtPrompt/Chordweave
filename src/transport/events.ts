import { voiceChord } from "../theory";
import type { AbsNote } from "../store/melody";
import { startBeats, type TimelineItem } from "../store/progression";

/** Spur einer Note: Akkord, getrennter Bass bzw. Melodie. */
export type NotePart = "chord" | "bass" | "melody";

export interface NoteEvent {
  midi: number;
  time: number;
  duration: number;
  velocity: number;
  part?: NotePart;
}

export const DEFAULT_VELOCITY = 0.8;
/** Abstand in Beats vor dem nächsten Anschlag, damit Note-Off vor Note-On liegt. */
export const NOTE_GAP = 0.02;
const GAP = NOTE_GAP;

export function buildEvents(items: TimelineItem[]): NoteEvent[] {
  const starts = startBeats(items);
  // N.C. klingt stumm
  return items.flatMap((item, idx) =>
    (item.chord ? voiceChord(item.chord) : []).map((midi) => ({
      midi,
      time: starts[idx],
      duration: item.beats - GAP,
      velocity: DEFAULT_VELOCITY,
    })),
  );
}

/**
 * Melodie-Ereignisse aus der klingenden Melodie (`soundingMelody`): Anschlag MIDI 1–127 → 0–1, jede Note endet NOTE_GAP
 * vor ihrem Ende (Note-Off vor dem nächsten Note-On, auch bei gleicher Tonhöhe).
 */
export function melodyEvents(notes: readonly AbsNote[]): NoteEvent[] {
  return notes.map((n) => ({
    midi: n.pitch,
    time: n.start,
    duration: Math.max(GAP, n.beats - GAP),
    velocity: Math.min(1, Math.max(1, n.velocity) / 127),
    part: "melody" as const,
  }));
}

export interface ScheduledNote {
  time: number;
  midi: number;
  velocity: number;
  type: "on" | "off";
  /** Melodie-Ereignis (eigene Ausgänge und eigener Stumm-Schalter); fehlt bei Akkord- und Bass-Noten. */
  melody?: true;
}

export function clipEvents(events: NoteEvent[], start: number, end: number): NoteEvent[] {
  return events
    .filter((e) => e.time < end && e.time + e.duration > start)
    .map((e) => {
      const from = Math.max(e.time, start);
      // Am Loop-Ende abgeschnittene Noten behalten die Lücke vor dem nächsten Durchlauf.
      const to = e.time + e.duration > end ? end - GAP : e.time + e.duration;
      return { ...e, time: from - start, duration: to - from };
    })
    .filter((e) => e.duration > 0);
}

/** Zerlegt Noten in eigene Note-On- und Note-Off-Ereignisse; Offs vor Ons bei gleicher Zeit. */
export function toScheduled(events: NoteEvent[]): ScheduledNote[] {
  const out: ScheduledNote[] = events.flatMap((e) => {
    const tag = e.part === "melody" ? { melody: true as const } : {};
    return [
      { time: e.time, midi: e.midi, velocity: e.velocity, type: "on" as const, ...tag },
      { time: e.time + e.duration, midi: e.midi, velocity: 0, type: "off" as const, ...tag },
    ];
  });
  return out.sort((a, b) => a.time - b.time || (a.type === b.type ? 0 : a.type === "off" ? -1 : 1));
}

export function beatsToSeconds(beats: number, bpm: number): number {
  return (beats * 60) / bpm;
}
