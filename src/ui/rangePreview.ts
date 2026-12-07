// Vorschau eines ersetzten Bereichs (Reharmonisierung): Akkord davor, neue Akkorde, Akkord danach – mit den
// Taktartwechseln, die das Übernehmen setzt (`replaceItems`: Wechsel nach Startzeit). Vorschau = Übernehmen (rein).
import type { Meter } from "../meter";
import { meterAt, replaceItems, type TimelineItem } from "../store/progression";
import type { Chord } from "../theory";

export interface RangePreview {
  /** null = N.C. (klingt stumm). */
  chords: (Chord | null)[];
  beats: number[];
  /** Taktartwechsel je Akkord der Vorschau (der erste nie: seine Taktart ist `meter`). */
  meters: (Meter | undefined)[];
  /** Taktart am ersten Akkord der Vorschau. */
  meter: Meter;
  /** 1, wenn der Akkord danach mitklingt (er wird nicht neu geführt). */
  fixedTail: number;
}

/** Vorschau für „Bereich [from, to] durch chords/beats ersetzen“ in der Folge items (Anfangstaktart startMeter). */
export function rangePreview(
  items: TimelineItem[], startMeter: Meter, from: number, to: number, chords: (Chord | null)[], beats: number[],
): RangePreview {
  const lo = Math.max(0, from - 1);
  const hi = Math.min(items.length - 1, to + 1);
  const replaced = replaceItems(items.slice(lo, hi + 1), from - lo, to - lo, chords, beats);
  return {
    chords: replaced.map((i) => i.chord),
    beats: replaced.map((i) => i.beats),
    meters: replaced.map((i, k) => (k === 0 ? undefined : i.meter)),
    meter: replaced[0]?.meter ?? meterAt(items, startMeter, lo - 1),
    fixedTail: hi > to ? 1 : 0,
  };
}
