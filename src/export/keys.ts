// Tonartwechsel für Exporte: Tonart an einem Schlag und Wechsel in einem Bereich.
import { keysEqual, type Key } from "../theory";
import type { TimelineItem } from "../store/progression";

/**
 * Geltende Tonart am Schlag `beat`: die des Akkords, der dort klingt (Wechsel an den Akkorden, `startKey` =
 * Anfangstonart); nach dem Ende die des letzten Akkords, ohne Akkorde die Anfangstonart.
 */
export function keyAtBeat(items: readonly TimelineItem[], startKey: Key, beat: number): Key {
  let key = startKey;
  let t = 0;
  for (const item of items) {
    if (t > beat) break;
    if (item.key) key = item.key;
    t += item.beats;
  }
  return key;
}

export interface KeyChangeAt {
  /** Zeitpunkt in Schlägen relativ zum Bereichsanfang. */
  time: number;
  key: Key;
}

/**
 * Tonarten im Bereich [start, end): zuerst die Tonart am Bereichsanfang (Zeit 0), dann je Akkord mit Wechsel, der im
 * Bereich beginnt; ein Wechsel auf die schon geltende Tonart entfällt.
 */
export function keyChangesInRange(items: readonly TimelineItem[], startKey: Key, start: number, end: number): KeyChangeAt[] {
  const out: KeyChangeAt[] = [{ time: 0, key: keyAtBeat(items, startKey, start) }];
  let t = 0;
  for (const item of items) {
    if (t >= end) break;
    if (item.key && t > start && !keysEqual(item.key, out[out.length - 1].key)) out.push({ time: t - start, key: item.key });
    t += item.beats;
  }
  return out;
}
