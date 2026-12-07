/**
 * Test-Helfer: Nachbildung des Tone-Kontexts mit Worker-Ticks für den SynthSink (nur für Tests, per vi.mock("tone")).
 *
 * - Audiozeit `audio` (= Tone.immediate()), Kontextzeit `now()` = Audiozeit + Lookahead (= Tone.now()).
 * - Context.setTimeout feuert wie in Tone 15 nur bei einem Tick (alle `TICK_S`, ab der Phase), sobald now() ≥ Zeit,
 *   in der Reihenfolge der Zeiten (gleiche Zeit: Reihenfolge des Anlegens; Context._timeoutLoop, Timeline) – auch,
 *   wenn er im selben Tick gelöscht wurde.
 * - PolySynth wie Tone 15: Zeit ≤ now() → sofort, sonst über Context.setTimeout (_scheduleEvent); triggerRelease trifft
 *   die erste nicht als gelöst markierte Stimme der Tonhöhe, sonst nichts; releaseAll beendet alle Stimmen, markiert
 *   sie aber nicht als gelöst (Eigenheit von Tone 15).
 */

export const LOOKAHEAD = 0.1;
export const TICK_S = 0.05;

interface Timeout {
  id: number;
  time: number;
  seq: number;
  fn: () => void;
}

interface Voice {
  midi: number;
  released: boolean;
  sounding: boolean;
}

export class TickContext {
  audio = 0;
  private nextTick = 0;
  private timeouts: Timeout[] = [];
  private nextId = 1;
  private seq = 0;
  /** Alle angelegten Synths (für die Hänger-Prüfung). */
  readonly synths: FakePolySynth[] = [];

  now(): number {
    return this.audio + LOOKAHEAD;
  }

  setTimeout(fn: () => void, seconds: number): number {
    const id = this.nextId++;
    this.timeouts.push({ id, time: this.now() + seconds, seq: this.seq++, fn });
    return id;
  }

  clearTimeout(id: number): void {
    this.timeouts = this.timeouts.filter((t) => t.id !== id);
  }

  /** Neu beginnen bei Audiozeit `audio`, erster Tick nach `phase` Sekunden (Phase des Worker-Tickers). */
  reset(audio: number, phase: number): void {
    this.audio = audio;
    this.nextTick = audio + phase;
    this.timeouts = [];
    this.synths.length = 0;
  }

  /**
   * Lässt die Audiozeit bis `to` laufen; an jedem Tick feuern die fälligen Timeouts. `before(t)` läuft, bevor die
   * Audiozeit t erreicht (z. B. Fake-Timer von Vitest bis dahin vorrücken).
   */
  advance(to: number, before?: (t: number) => void): void {
    while (this.nextTick <= to + 1e-12) {
      const t = this.nextTick;
      before?.(t);
      this.audio = Math.max(this.audio, t);
      this.tick();
      this.nextTick += TICK_S;
    }
    before?.(to);
    this.audio = Math.max(this.audio, to);
  }

  /**
   * Wie Context._timeoutLoop: über eine Kopie der fälligen Timeouts (Timeline.forEachBefore → _iterate mit slice), je
   * Callback, danach entfernt. Ein im selben Tick gelöschter Timeout feuert deshalb trotzdem, ein im Tick neu
   * angelegter erst beim nächsten.
   */
  private tick(): void {
    const now = this.now();
    const due = this.timeouts.filter((t) => t.time <= now).sort((a, b) => a.time - b.time || a.seq - b.seq);
    for (const t of due) {
      t.fn();
      this.timeouts = this.timeouts.filter((x) => x !== t);
    }
  }

  /** Noch klingende Stimmen aller Synths (Tonhöhen, sortiert). */
  sounding(): number[] {
    return this.synths.flatMap((s) => s.voices.filter((v) => v.sounding).map((v) => v.midi)).sort((a, b) => a - b);
  }
}

export const ctx = new TickContext();

export class FakePolySynth {
  voices: Voice[] = [];
  volume = { value: 0 };

  constructor() {
    ctx.synths.push(this);
  }

  get activeVoices(): number {
    return this.voices.filter((v) => v.sounding).length;
  }

  connect(): this {
    return this;
  }

  private schedule(time: number, fn: () => void): void {
    if (time <= ctx.now()) fn();
    else ctx.setTimeout(() => this.schedule(time, fn), time - ctx.now());
  }

  triggerAttack(midi: number, time: number): this {
    this.schedule(time, () => {
      this.voices.push({ midi, released: false, sounding: true });
    });
    return this;
  }

  triggerRelease(midi: number, time: number): this {
    this.schedule(time, () => {
      const v = this.voices.find((x) => x.midi === midi && !x.released);
      if (v) {
        v.released = true;
        v.sounding = false;
      }
    });
    return this;
  }

  releaseAll(): this {
    for (const v of this.voices) v.sounding = false;
    return this;
  }

  get(): { envelope: { release: number } } {
    return { envelope: { release: 1 } };
  }

  set(): void {}

  dispose(): void {}
}

/** Fabrik für vi.mock("tone", …): Frequenzen bleiben MIDI-Nummern. */
export function toneMock(): Record<string, unknown> {
  return {
    PolySynth: FakePolySynth,
    Synth: class {},
    FMSynth: class {},
    MonoSynth: class {},
    Frequency: (m: number) => ({ toFrequency: () => m }),
    getContext: () => ctx,
    now: () => ctx.now(),
    immediate: () => ctx.audio,
  };
}
