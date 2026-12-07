// Takte der Folge für die Melodie-Eingabe, rein: Raster, Vorzähler und Metronom liegen am echten Takt der
// Takt-Abbildung (`barMap`), nicht relativ zum Einsatz. Vor Beat 0 geht es in der Taktart des ersten Takts rückwärts
// weiter (Vorzähler), hinter dem Ende der Folge in der zuletzt geltenden Taktart.
import { barBeats, type Meter } from "../meter";
import type { Bar } from "../store/progression";

/** Ein Takt der (fortgesetzten) Abbildung: Nummer ab 0 (vor der Folge negativ), Anfang, Länge, Taktart. */
export interface BarSpan {
  index: number;
  start: number;
  length: number;
  meter: Meter;
}

const EPS = 1e-9;
const FALLBACK: Meter = { num: 4, den: 4 };

/** Größter Index i mit bars[i].start ≤ x (bars aufsteigend, nicht leer). */
function indexAt(bars: readonly Bar[], x: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].start <= x + EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Takt, der x enthält (Anfang ≤ x < Ende); vor 0 und hinter dem Ende fortgesetzt. */
export function barSpanAt(bars: readonly Bar[], x: number): BarSpan {
  if (!bars.length) {
    const len = barBeats(FALLBACK);
    const k = Math.floor(x / len + EPS);
    return { index: k, start: k * len, length: len, meter: FALLBACK };
  }
  if (x < -EPS) {
    const meter = bars[0].meter;
    const len = barBeats(meter);
    const k = Math.floor(x / len + EPS);
    return { index: k, start: k * len, length: len, meter };
  }
  const last = bars[bars.length - 1];
  const end = last.start + last.length;
  if (x >= end - EPS) {
    const len = barBeats(last.meter);
    const k = Math.max(0, Math.floor((x - end) / len + EPS));
    return { index: bars.length + k, start: end + k * len, length: len, meter: last.meter };
  }
  const i = indexAt(bars, x);
  const b = bars[i];
  return { index: i, start: b.start, length: b.length, meter: b.meter };
}

/** Lückenlose Takte ab dem Takt, der x enthält (endlos – der Aufrufer bricht ab). */
export function* barsFrom(bars: readonly Bar[], x: number): Generator<BarSpan, never> {
  let span = barSpanAt(bars, x);
  for (;;) {
    yield span;
    span = barSpanAt(bars, span.start + span.length);
  }
}
