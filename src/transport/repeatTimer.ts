/** Uhr mit einmaligen Timeouts (Sekunden), z. B. der Tone-Kontext (Context.setTimeout/clearTimeout). */
export interface TimeoutClock {
  setTimeout(fn: () => void, seconds: number): number;
  clearTimeout(id: number): unknown;
}

/**
 * Wiederholender Timer als Kette einmaliger Timeouts, der sich nur neu plant, solange er läuft. Grund: Tone 15
 * Context.setInterval plant die Wiederholung nach dem Callback mit derselben ID neu (`fn(); intervalFn();`) – ein
 * clearInterval aus dem Callback heraus bleibt dadurch wirkungslos, das Intervall läuft ewig weiter.
 * `stop` (auch aus dem Callback heraus) beendet die Kette sicher; `start` nach `stop` beginnt eine neue.
 */
export class RepeatTimer {
  private id: number | null = null;
  /** Zählt Starts/Stopps: Ein Callback plant nur neu, wenn seine Kette noch die aktuelle ist. */
  private gen = 0;

  constructor(
    private readonly clock: TimeoutClock,
    private readonly fn: () => void,
    private readonly seconds: number,
  ) {}

  get running(): boolean {
    return this.id !== null;
  }

  start(): void {
    if (this.id !== null) return;
    const gen = ++this.gen;
    this.id = this.clock.setTimeout(() => this.tick(gen), this.seconds);
  }

  stop(): void {
    this.gen++;
    if (this.id !== null) this.clock.clearTimeout(this.id);
    this.id = null;
  }

  private tick(gen: number): void {
    if (gen !== this.gen) return;
    this.fn();
    if (gen !== this.gen) return; // im Callback gestoppt (ggf. neu gestartet)
    this.id = this.clock.setTimeout(() => this.tick(gen), this.seconds);
  }
}
