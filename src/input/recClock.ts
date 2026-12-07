import { barBeats, countUnit, pulses, type Meter } from "../meter";
import type { Bar } from "../store/progression";
import { barSpanAt, barsFrom } from "./barGrid";

/** Ein Takt Vorzähler (ein Takt der Taktart am Anfügeort). */
export const COUNT_IN_BARS = 1;

export interface RecPosition {
  /** true im Vorzähler. */
  countIn: boolean;
  /** Takt ab 1 (im Vorzähler: Takt des Vorzählers ab 1). */
  bar: number;
  /** Zählzeit im Takt ab 1 (x/4 jede Viertel, x/8 die Gruppenanfänge). */
  beat: number;
}

/** Metronom-Klick: Beat ab dem ersten Vorzähler-Klick; „bar“ = Eins (betont), „pulse“ = Zählzeit, „sub“ = leise Achtel. */
export interface Click {
  beat: number;
  kind: "bar" | "pulse" | "sub";
}

const EPS = 1e-9;

/**
 * Klick Nummer k (ab 0) im Metronom der Taktart: Klicks im Abstand der Zählzeit-Einheit (x/4 Viertel, x/8 Achtel); die
 * Eins betont, die übrigen Zählzeiten normal, in x/8 die Achtel dazwischen leise.
 */
export function clickAt(meter: Meter, k: number): Click {
  const beat = k * countUnit(meter);
  const bar = barBeats(meter);
  const offset = beat - Math.floor(beat / bar + EPS) * bar;
  if (Math.abs(offset) < EPS) return { beat, kind: "bar" };
  return { beat, kind: pulses(meter).some((p) => Math.abs(p - offset) < EPS) ? "pulse" : "sub" };
}

/** Alle Klicks von `bars` Takten (Prüfung, Mess-Helfer). */
export function metronomeClicks(meter: Meter, bars: number): Click[] {
  const n = Math.round((bars * barBeats(meter)) / countUnit(meter));
  return Array.from({ length: Math.max(0, n) }, (_, k) => clickAt(meter, k));
}

/**
 * Zeitbasis der Aufnahme in Millisekunden (performance.now()): `firstClickMs` ist der erste Klick des Vorzählers;
 * Beat 0 liegt einen Vorzähler-Takt (in der Taktart) später. Feste Taktart und festes Tempo während der Aufnahme.
 */
export class RecClock {
  readonly msPerBeat: number;
  readonly startMs: number;
  readonly countInBeats: number;

  constructor(
    readonly firstClickMs: number,
    bpm: number,
    readonly meter: Meter,
  ) {
    this.msPerBeat = 60000 / bpm;
    this.countInBeats = COUNT_IN_BARS * barBeats(meter);
    this.startMs = firstClickMs + this.countInBeats * this.msPerBeat;
  }

  /** Beat relativ zum Aufnahmebeginn (< 0 im Vorzähler). */
  beatAt(ms: number): number {
    return (ms - this.startMs) / this.msPerBeat;
  }

  /** Anzeige „Takt x · y“; vor dem ersten Klick Zählzeit 1 des Vorzählers. */
  position(ms: number): RecPosition {
    return positionOfBeat(this.beatAt(ms), this.meter, this.countInBeats);
  }

  /** Klick Nummer k ab dem ersten Vorzähler-Klick. */
  click(k: number): Click {
    return clickAt(this.meter, k);
  }
}

/**
 * Zeitbasis der Melodie-Aufnahme am echten Takt: Beat 0 ist der Einsatz `entry` (absoluter Beat der Folge), der
 * Vorzähler dauert einen Takt der Taktart am Einsatz und endet dort. Klicks und Betonung folgen der Takt-Abbildung
 * `bars` (Zählzeit-Einheit des jeweiligen Takts ab seinem Anfang, Eins betont; vor Beat 0 der Folge in der Taktart des
 * ersten Takts, hinter dem Ende in der zuletzt geltenden) – ein Einsatz mitten im Takt hört also die Zählzeiten davor
 * und die nächste Eins am echten Taktanfang. `anchorMs` ist der Beginn des Vorzählers (der erste Klick kann später
 * liegen, wenn der Einsatz zwischen zwei Zählzeit-Einheiten liegt). Festes Tempo.
 */
export class BarClock {
  readonly msPerBeat: number;
  readonly startMs: number;
  readonly countInBeats: number;
  /** Taktart am Einsatz. */
  readonly meter: Meter;
  private readonly from: number;
  private readonly clicks: Click[] = [];
  private readonly stream: Generator<Click, never>;

  constructor(
    readonly anchorMs: number,
    bpm: number,
    private readonly bars: readonly Bar[],
    readonly entry: number,
  ) {
    this.msPerBeat = 60000 / bpm;
    this.meter = barSpanAt(bars, entry).meter;
    this.countInBeats = COUNT_IN_BARS * barBeats(this.meter);
    this.startMs = anchorMs + this.countInBeats * this.msPerBeat;
    this.from = entry - this.countInBeats;
    this.stream = barClicks(bars, this.from);
  }

  /** Beat relativ zum Einsatz (< 0 im Vorzähler). */
  beatAt(ms: number): number {
    return (ms - this.startMs) / this.msPerBeat;
  }

  /** Anzeige: im Vorzähler die Zählzeit, danach Takt der Folge · Zählzeit. */
  position(ms: number): RecPosition {
    return barPosition(this.bars, this.entry, this.beatAt(ms));
  }

  /** Klick Nummer k; `beat` ab dem Beginn des Vorzählers. */
  click(k: number): Click {
    while (this.clicks.length <= k) {
      const c = this.stream.next().value;
      this.clicks.push({ beat: c.beat - this.from, kind: c.kind });
    }
    return this.clicks[k];
  }
}

/** Klicks der Takt-Abbildung ab `from` (absolute Beats): Zählzeit-Einheit je Takt ab seinem Anfang. */
function* barClicks(bars: readonly Bar[], from: number): Generator<Click, never> {
  const spans = barsFrom(bars, from);
  for (;;) {
    const span = spans.next().value;
    const unit = countUnit(span.meter);
    const counts = pulses(span.meter);
    for (let o = 0; o < span.length - EPS; o += unit) {
      const beat = span.start + o;
      if (beat < from - EPS) continue;
      const kind = o < EPS ? "bar" : counts.some((p) => Math.abs(p - o) < EPS) ? "pulse" : "sub";
      yield { beat, kind };
    }
  }
}

/**
 * Anzeige „Takt x · y“ der Melodie-Aufnahme: Beat `b` relativ zum Einsatz `entry`; Takt der Folge (ab 1) und
 * Zählzeit im Takt der Abbildung; davor (b < 0) Vorzähler mit der Zählzeit am echten Takt.
 */
export function barPosition(bars: readonly Bar[], entry: number, b: number): RecPosition {
  const abs = entry + b;
  const span = barSpanAt(bars, abs);
  const offset = abs - span.start;
  const beat = Math.max(1, pulses(span.meter).filter((p) => p < span.length - EPS && p <= offset + EPS).length);
  return b < -EPS ? { countIn: true, bar: 1, beat } : { countIn: false, bar: span.index + 1, beat };
}

/** Takt (ab 1) und Zählzeit (ab 1) einer Position ≥ 0 in Takten fester Taktart. */
function barAndPulse(b: number, meter: Meter): { bar: number; beat: number } {
  const len = barBeats(meter);
  const bar = Math.floor(b / len + EPS);
  const offset = b - bar * len;
  return { bar: bar + 1, beat: Math.max(1, pulses(meter).filter((p) => p <= offset + EPS).length) };
}

/**
 * Anzeige „Takt x · y“ zu einem Beat relativ zum Aufnahmebeginn (Takte der Taktart ab Beat 0, y = Zählzeit); davor
 * (b < 0) Position im Vorzähler mit `countInBeats` Beats (ohne Vorzähler, z. B. Aufnahme mit Clock: Takt 1 · 1).
 */
export function positionOfBeat(b: number, meter: Meter, countInBeats: number): RecPosition {
  if (b < 0) {
    if (countInBeats <= 0) return { countIn: false, bar: 1, beat: 1 };
    return { countIn: true, ...barAndPulse(Math.max(0, b + countInBeats), meter) };
  }
  return { countIn: false, ...barAndPulse(b, meter) };
}

/**
 * Zeitpunkt (performance.now()), zu dem ein bei Audiozeit `audioTime` geplanter Klang hörbar ist: Abstand zur
 * aktuellen Audiozeit plus Ausgangslatenz (`contextLatency`). So liegen die Klicks und
 * die gespielten Akkorde (Zeitbasis des Trackers) auf derselben Zeitachse.
 */
export function audibleAtMs(audioTime: number, currentTime: number, nowMs: number, latencyS: number | undefined): number {
  const latency = latencyS !== undefined && Number.isFinite(latencyS) && latencyS > 0 ? latencyS : 0;
  return nowMs + (audioTime - currentTime + latency) * 1000;
}

type LatencyFields = { outputLatency?: number; baseLatency?: number };

/**
 * Ausgangslatenz in Sekunden eines Audiokontexts. Tones `rawContext` ist in Tone 15 ein Wrapper
 * (standardized-audio-context) ohne `outputLatency`; der native AudioContext liegt in `_nativeAudioContext`.
 * Reihenfolge: native outputLatency, outputLatency des Kontexts, baseLatency (nativ, dann Kontext), sonst 0.
 */
export function contextLatency(raw: (LatencyFields & { _nativeAudioContext?: LatencyFields }) | null | undefined): number {
  const native = raw?._nativeAudioContext;
  for (const v of [native?.outputLatency, raw?.outputLatency, native?.baseLatency, raw?.baseLatency]) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}
