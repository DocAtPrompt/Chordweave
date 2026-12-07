/**
 * Drossel (rein, Uhr von außen): höchstens eine Aktualisierung je `intervalMs` (Anzeige der Melodie-Aufnahme). Der
 * Aufrufer fragt die Wartezeit ab, plant ggf. einen Zeitgeber und markiert jede Aktualisierung.
 */
export class Throttle {
  private last = Number.NEGATIVE_INFINITY;

  constructor(private readonly intervalMs: number) {}

  /** Wartezeit in ms bis zur nächsten erlaubten Aktualisierung (0 = jetzt). */
  delay(now: number): number {
    return Math.max(0, this.last + this.intervalMs - now);
  }

  mark(now: number): void {
    this.last = now;
  }

  reset(): void {
    this.last = Number.NEGATIVE_INFINITY;
  }
}
