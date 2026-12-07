/**
 * Fortlaufende Beat-Uhr über einer Sekunden-Uhr (z. B. Audiozeit) mit wechselndem Tempo: Ein Tempowechsel setzt einen
 * neuen Anker, die Beat-Zählung läuft stetig weiter (Pattern-Schalter).
 */
export class TempoClock {
  private beat0 = 0;
  private time0 = 0;
  private tempo: number;

  constructor(bpm: number, time = 0) {
    this.tempo = bpm > 0 ? bpm : 120;
    this.time0 = time;
  }

  get bpm(): number {
    return this.tempo;
  }

  beatAt(time: number): number {
    return this.beat0 + ((time - this.time0) * this.tempo) / 60;
  }

  timeAt(beat: number): number {
    return this.time0 + ((beat - this.beat0) * 60) / this.tempo;
  }

  /** Tempo ab `time` (spätere Beats laufen im neuen Tempo); ungültige Werte werden ignoriert. */
  setBpm(bpm: number, time: number): void {
    if (!(bpm > 0) || bpm === this.tempo) return;
    this.beat0 = this.beatAt(time);
    this.time0 = time;
    this.tempo = bpm;
  }
}
