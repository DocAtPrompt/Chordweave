import type { ScheduledNote } from "../transport/events";
import { PAD_EPS } from "./padPattern";

const EPS = 1e-6;
const byTime = (a: ScheduledNote, b: ScheduledNote) =>
  a.time - b.time || (a.type === b.type ? a.midi - b.midi : a.type === "off" ? -1 : 1);

/**
 * Warteschlange vorausgeplanter Pattern-Ereignisse (Zeiten in Beats): Nur was kurz bevorsteht, geht an die
 * Klangerzeuger (`take`); alles andere lässt sich noch zurücknehmen (`cancel`, aus PadPattern.change/release).
 * Gleiche Zeit: Note-Off vor Note-On.
 */
export class NoteQueue {
  private q: ScheduledNote[] = [];

  get size(): number {
    return this.q.length;
  }

  add(notes: ScheduledNote[]): void {
    if (!notes.length) return;
    this.q.push(...notes);
    this.q.sort(byTime);
  }

  /** Entfernt je zurückgenommenem Ereignis ein gleiches (Zeit, Ton, Art); liefert die nicht gefundenen. */
  cancel(notes: ScheduledNote[]): ScheduledNote[] {
    const missing: ScheduledNote[] = [];
    for (const n of notes) {
      const i = this.q.findIndex((x) => x.midi === n.midi && x.type === n.type && Math.abs(x.time - n.time) < EPS);
      if (i >= 0) this.q.splice(i, 1);
      else missing.push(n);
    }
    return missing;
  }

  /**
   * Entnimmt alle Ereignisse vor `until` (sortiert). Ein Ereignis nur um Rundungsfehler davor (innerhalb PAD_EPS)
   * bleibt: PadPattern rechnet es zu `until` – ein Wechsel bzw. Loslassen ab dort nimmt es zurück, soundingAt hält sein
   * Off für noch ausstehend (sonst On ohne Off bzw. Neu-Anschlag ohne Off).
   */
  take(until: number): ScheduledNote[] {
    let n = 0;
    while (n < this.q.length && this.q[n].time < until - PAD_EPS) n++;
    return this.q.splice(0, n);
  }

  clear(): void {
    this.q = [];
  }
}
