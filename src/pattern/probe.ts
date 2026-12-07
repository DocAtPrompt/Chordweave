import type { Bar } from "../store/progression";
import type { NoteEvent, NotePart } from "../transport/events";
import { barPosition } from "../transport/barPosition";

/** Ein Anschlagzeitpunkt der gerenderten Noten (Mess-Helfer der Browser-Prüfung). */
export interface Hit {
  /** Zeit in Beats (Vierteln), auf 1/1000 gerundet. */
  beat: number;
  /** Takt und Zählzeit (ab 1) laut Takt-Abbildung. */
  bar: number;
  count: number;
  /** Höchste Velocity der Töne dieses Zeitpunkts. */
  velocity: number;
  notes: number;
  /** „bass“, wenn nur Basstöne angeschlagen werden, sonst „chord“. */
  part: NotePart;
}

/** Note-On-Zeitpunkte (gruppiert) im Bereich [from, to) mit Takt-Position – prüft Pattern-Ausrichtung ohne Ohr. */
export function hitTimes(events: readonly NoteEvent[], bars: readonly Bar[], from = 0, to = Infinity): Hit[] {
  const map = new Map<number, Hit>();
  for (const e of events) {
    if (e.time < from - 1e-9 || e.time >= to - 1e-9) continue;
    const beat = Math.round(e.time * 1000) / 1000;
    const hit = map.get(beat);
    const part: NotePart = e.part === "bass" ? "bass" : "chord";
    if (hit) {
      hit.notes++;
      hit.velocity = Math.max(hit.velocity, Math.round(e.velocity * 1000) / 1000);
      if (part === "chord") hit.part = "chord";
    } else {
      const pos = barPosition(bars, e.time);
      map.set(beat, { beat, bar: pos.bar, count: pos.beat, velocity: Math.round(e.velocity * 1000) / 1000, notes: 1, part });
    }
  }
  return [...map.values()].sort((a, b) => a.beat - b.beat);
}

/** Ein Anschlag der Melodie (Mess-Helfer der Browser-Prüfung). */
export interface MelodyHit {
  /** Zeit in Beats, auf 1/1000 gerundet; Länge in Beats (klingend, ohne die Lücke vor dem nächsten Anschlag). */
  beat: number;
  beats: number;
  bar: number;
  count: number;
  pitch: number;
  /** Anschlag 0–1 (wie die Wiedergabe). */
  velocity: number;
  /** MIDI-Kanal (1–16). */
  channel: number;
}

/** Melodie-Anschläge im Bereich [from, to) mit Takt · Zählzeit und Kanal – dieselben Ereignisse wie Wiedergabe und Export. */
export function melodyHits(events: readonly NoteEvent[], bars: readonly Bar[], channel: number, from = 0, to = Infinity): MelodyHit[] {
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return events
    .filter((e) => e.part === "melody" && e.time >= from - 1e-9 && e.time < to - 1e-9)
    .map((e) => {
      const pos = barPosition(bars, e.time);
      return { beat: r(e.time), beats: r(e.duration), bar: pos.bar, count: pos.beat, pitch: e.midi, velocity: r(e.velocity), channel };
    })
    .sort((a, b) => a.beat - b.beat);
}
