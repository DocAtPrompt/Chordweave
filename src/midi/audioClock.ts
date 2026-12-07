/**
 * Stabile Abbildung Audiozeit (Tone-Kontext, Sekunden) → performance.now() (ms) für MIDI-Zeitstempel.
 *
 * Bisher: `performance.now() + (t − currentTime)·1000` je Aufruf. Beide Uhren sind gerastert (performance.now in
 * WKWebView 1 ms; currentTime springt je Audio-Rückruf um mehrere 128er-Blöcke, ≈ 3–21 ms) – Töne eines Akkords bekamen
 * so verschiedene Zeitstempel und Schlagabstände schwankten um mehrere ms.
 *
 * Jetzt: Jede Messung (bei jedem Ton und regelmäßig im Takt des Tone-Kontexts, `observe`) ergibt
 * m = perf − currentTime·1000. currentTime hinkt höchstens hinterher, nie voraus, also gilt m ≥ Versatz − Auflösung;
 * das Minimum der Messungen der letzten `WINDOW_MS` liegt dicht am wahren Versatz und folgt einer Drift der Audiouhr.
 * Die Zeitstempel hängen an einem Anker: gleiche Audiozeit → gleicher Zeitstempel, Abstände exakt. Neu verankert wird,
 * wenn die Schätzung mehr als `reanchorMs` unter bzw. das Doppelte über dem Anker liegt (tiefer = sichere Information;
 * höher kann vom Herausfallen einer alten Messung aus dem Fenster stammen). Liegen mehrere Messungen weit darüber
 * (Kontext angehalten und fortgesetzt, neuer Kontext), gelten sofort nur noch sie.
 */
export interface AudioNow {
  /** currentTime des Audio-Kontexts in s. */
  audio: number;
  /** performance.now() in ms. */
  perf: number;
}

export interface AudioClockOptions {
  /** Auflösung von performance.now (ms); die Hälfte wird als Mittel aufgeschlagen. */
  resolutionMs?: number;
  /** Abweichung der Schätzung unter den Anker, ab der neu verankert wird (ms; darüber das Doppelte). */
  reanchorMs?: number;
}

/** Fenster für das Minimum: eine Drift der Audiouhr folgt höchstens so verzögert (50 ppm × 10 s = 0,5 ms). */
const WINDOW_MS = 10_000;
/** Große Sprünge: nach `JUMP_SAMPLES` Messungen mehr als `JUMP_MS` über der Schätzung gelten nur noch sie. */
const JUMP_MS = 50;
const JUMP_SAMPLES = 3;
/** Aufrufe für dieselbe Audiozeit innerhalb dieser Spanne gehören zusammen (ein Planungsdurchlauf). */
const SAME_CALL_MS = 5;

/** Minimum über ein gleitendes Zeitfenster (monotone Warteschlange). */
class MinWindow {
  private q: { perf: number; m: number }[] = [];

  constructor(private readonly spanMs: number) {}

  push(perf: number, m: number): void {
    while (this.q.length && this.q[this.q.length - 1].m >= m) this.q.pop();
    this.q.push({ perf, m });
    while (this.q[0].perf < perf - this.spanMs) this.q.shift();
  }

  get min(): number {
    return this.q.length ? this.q[0].m : Infinity;
  }

  reset(): void {
    this.q = [];
  }
}

export class AudioClockMap {
  private readonly resolution: number;
  private readonly reanchor: number;
  private readonly window = new MinWindow(WINDOW_MS);
  /** Jüngste Messungen weit über der Schätzung (Sprung der Audiouhr). */
  private jumped: { perf: number; m: number }[] = [];
  private anchor: number | null = null;
  /**
   * Letzte Abbildung: dieselbe Audiozeit kurz hintereinander (Töne eines Akkords, Note-Off und Note-On am selben
   * Schlag) → derselbe Zeitstempel, auch wenn dazwischen neu verankert wurde.
   */
  private last: { audio: number; stamp: number; at: number; anchor: number } | null = null;

  constructor(o: AudioClockOptions = {}) {
    this.resolution = o.resolutionMs ?? 1;
    this.reanchor = o.reanchorMs ?? 1;
  }

  /** Zeitstempel (performance.now-Basis, ms) für die Audiozeit `audioTime` (s). */
  toPerf(audioTime: number, now: AudioNow): number {
    this.observe(now);
    const last = this.last;
    const anchor = this.anchor as number;
    // Nach einem großen Sprung (Kontext fortgesetzt) gilt der neue Anker sofort.
    if (last && last.audio === audioTime && now.perf - last.at <= SAME_CALL_MS && Math.abs(anchor - last.anchor) < JUMP_MS) {
      last.at = now.perf;
      return last.stamp;
    }
    this.last = { audio: audioTime, stamp: anchor + audioTime * 1000, at: now.perf, anchor };
    return this.last.stamp;
  }

  /** Eine Messung ohne Ton (regelmäßig, damit die Schätzung auch bei wenigen Tönen dicht bleibt). */
  observe(now: AudioNow): void {
    const m = now.perf - now.audio * 1000;
    const before = this.window.min;
    if (m - before > JUMP_MS) this.jumped.push({ perf: now.perf, m });
    else this.jumped = [];
    this.window.push(now.perf, m);
    if (this.jumped.length >= JUMP_SAMPLES) {
      this.window.reset();
      for (const s of this.jumped) this.window.push(s.perf, s.m);
      this.jumped = [];
    }
    const value = this.window.min + this.resolution / 2;
    if (this.anchor === null || value < this.anchor - this.reanchor || value > this.anchor + 2 * this.reanchor) {
      this.anchor = value;
    }
  }
}
