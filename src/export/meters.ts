// Taktarten für Exporte: Taktart an einem Schlag und Taktangaben in einem Bereich.
import type { Meter } from "../meter";
import { timeSigMarks } from "../notation/layout";
import { barMap, clampBeats, itemsInRange, type TimelineItem } from "../store/progression";

/**
 * Geltende Taktart am Schlag `beat`: die des Akkords, der dort klingt (Wechsel an den Akkorden, `startMeter` =
 * Anfangstaktart); nach dem Ende die des letzten Akkords, ohne Akkorde die Anfangstaktart.
 */
export function meterAtBeat(items: readonly TimelineItem[], startMeter: Meter, beat: number): Meter {
  let meter = startMeter;
  let t = 0;
  for (const item of items) {
    if (t > beat) break;
    if (item.meter) meter = item.meter;
    t += item.beats;
  }
  return meter;
}

export interface TimeSigAt {
  /** Zeitpunkt in Schlägen relativ zum Bereichsanfang. */
  time: number;
  /** Taktangabe (verkürzte Takte mit eigener, ggf. nicht wählbarer Taktart wie 2/4 oder 5/8). */
  sig: Meter;
}

/**
 * Taktangaben im Bereich [start, end) wie im Leadsheet: Takte ab dem Bereichsanfang (Taktart dort), Angabe am
 * Anfang, an jedem Wechsel und an verkürzten Takten (danach wieder die geltende). Zeiten relativ zum Bereichsanfang.
 */
export function timeSigsInRange(items: readonly TimelineItem[], startMeter: Meter, start: number, end: number): TimeSigAt[] {
  const part = itemsInRange([...items], start, end).map((i) => ({ ...i, beats: clampBeats(i.beats) }));
  const bars = barMap(part, meterAtBeat(items, startMeter, start));
  const marks = timeSigMarks(bars);
  const out: TimeSigAt[] = [];
  bars.forEach((bar, i) => {
    const sig = marks[i];
    if (sig && (i === 0 || bar.start < end - start)) out.push({ time: bar.start, sig });
  });
  return out;
}
