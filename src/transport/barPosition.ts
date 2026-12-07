import { barBeats, pulses, type Meter } from "../meter";
import { barIndexAt, type Bar } from "../store/progression";

// Takt-Position über die Takt-Abbildung: Anzeige „Takt x · y“, Taktart an einer Position, Tempo in punktierten
// Vierteln, letzte Zählzeit vor einem Ende. Rein; Positionen in Beats (Vierteln) ab Timeline-Anfang.

const EPS = 1e-9;

/** Takt, Beginn, Taktart und Zählzeiten (absolut) an der Position; hinter dem letzten Takt in dessen Taktart weiter. */
function barAt(bars: readonly Bar[], p: number): { index: number; start: number; meter: Meter; pulses: number[] } {
  const i = barIndexAt(bars, p);
  const bar = bars[i];
  const end = bar.start + bar.length;
  if (i < bars.length - 1 || p < end) return { index: i, start: bar.start, meter: bar.meter, pulses: bar.pulses };
  const len = barBeats(bar.meter);
  const k = Math.floor((p - end) / len);
  const start = end + k * len;
  return { index: i + 1 + k, start, meter: bar.meter, pulses: pulses(bar.meter).map((x) => start + x) };
}

/**
 * Takt (ab 1, fortlaufend über Wechsel und verkürzte Takte) und Zählzeit der Taktart (ab 1: x/4 jede Viertel, x/8
 * die Gruppenanfänge). Negative bzw. ungültige Positionen und eine leere Abbildung zählen als Anfang. Text über i18n.
 */
export function barPosition(bars: readonly Bar[], position: number): { bar: number; beat: number } {
  if (!bars.length || !Number.isFinite(position)) return { bar: 1, beat: 1 };
  // Rundungsreste knapp unter einer Zählzeit nicht als vorige zeigen.
  const p = Math.max(0, position) + EPS;
  const at = barAt(bars, p);
  const beat = Math.max(1, at.pulses.filter((x) => x <= p).length);
  return { bar: at.index + 1, beat };
}

/** Geltende Taktart an der Position (Transportanzeige); ohne Takte `fallback`. */
export function meterAtPosition(bars: readonly Bar[], position: number, fallback: Meter): Meter {
  if (!bars.length) return fallback;
  return barAt(bars, Number.isFinite(position) ? Math.max(0, position) + EPS : 0).meter;
}

/**
 * Tempo in punktierten Vierteln (♩. = BPM × 2/3) für Taktarten mit punktierten Vierteln als Zählzeit (6/8, 9/8, 12/8:
 * alle Gruppen dreiteilig, feste Gruppierung); sonst null. BPM zählt weiter die Viertel.
 */
export function dottedTempo(meter: Meter, bpm: number): number | null {
  if (meter.den !== 8 || meter.num % 3 !== 0) return null;
  return (bpm * 2) / 3;
}

/**
 * Länge der letzten Zählzeit vor `end` (bzw. der Rest seit ihrem Beginn, wenn `end` mitten in ihr liegt): Länge
 * eines Annäherungsakkords am Ende eines Akkords (x/4 ein Schlag, 6/8 eine punktierte Viertel). Ohne Takte 1.
 */
export function lastPulseLength(bars: readonly Bar[], end: number): number {
  if (!bars.length || !(end > 0)) return 1;
  const at = barAt(bars, end - EPS);
  const before = at.pulses.filter((x) => x < end - EPS);
  const from = before.length ? before[before.length - 1] : at.start;
  return Math.round((end - from) * 2) / 2 || 0.5;
}
