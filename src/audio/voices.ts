/**
 * Zählt angeschlagene, noch nicht losgelassene Stimmen je Tonhöhe.
 * Tone.PolySynth.releaseAll() markiert Stimmen nicht als losgelassen; deshalb löst allOff()
 * jede offene Stimme einzeln per triggerRelease, damit spätere Releases die richtige treffen.
 */
export class VoiceCounter {
  private readonly counts = new Map<number, number>();

  attack(midi: number): void {
    this.counts.set(midi, (this.counts.get(midi) ?? 0) + 1);
  }

  /** true, wenn für die Tonhöhe ein offener Anschlag bestand. */
  release(midi: number): boolean {
    const n = this.counts.get(midi) ?? 0;
    if (n <= 0) return false;
    if (n === 1) this.counts.delete(midi);
    else this.counts.set(midi, n - 1);
    return true;
  }

  /** Liefert alle offenen [Tonhöhe, Anzahl] und leert den Zähler. */
  drain(): [number, number][] {
    const out = [...this.counts.entries()];
    this.counts.clear();
    return out;
  }
}
