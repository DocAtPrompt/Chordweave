/**
 * Neu-Anschlag gehaltener Töne (Mithören, Live-Akkorde) nach dem allOff der Wiedergabe: allOff löst zur Kontextzeit
 * (Tone.now() = Audiozeit + Lookahead), der Neu-Anschlag folgt kurz danach – also in der Zukunft.
 */
export const RESTRIKE_DELAY = 0.01;

/**
 * Abstand eines Note-Off hinter dem eigenen Anschlag. Größer als 0: ein Lösen genau zur Anschlagszeit überginge die
 * Tone-Hüllkurve (Wert dort 0 → kein Release, der Ton hinge), und die Zeitgeber des SynthSink lösen in der Reihenfolge
 * ihrer Zeit aus.
 */
export const RELEASE_AFTER_STRIKE = 0.001;

/**
 * Zeit für das Note-Off eines Tons, der zur Audiozeit `struckAt` (zuletzt) angeschlagen wurde: `now`, aber nie vor dem
 * Anschlag (ein Note-Off bei Tone.immediate() vor einem noch geplanten Neu-Anschlag fand im SynthSink keinen offenen
 * Anschlag, der Ton hing).
 */
export function releaseAfter(now: number, struckAt: number): number {
  return Math.max(now, struckAt + RELEASE_AFTER_STRIKE);
}

/**
 * Neu angeschlagene Töne mit ihrer Anschlagszeit, für vorausgeplante Note-Offs (Pattern-Schalter: das Off eines
 * klingenden Pattern-Tons steht schon in der Warteschlange und kann vor dem Neu-Anschlag liegen). Das nächste Note-Off
 * je Ton kommt frühestens knapp hinter dem Neu-Anschlag (`releaseAfter`), danach gilt wieder die geplante Zeit. Ein On
 * desselben Tons, das davor läge (Legato-Wechsel im Fenster vor dem Neu-Anschlag), folgt zur Zeit dieses Offs (nach ihm
 * ausgegeben) – sonst beendete das verschobene Off den neuen Anschlag (DAW-Synth ohne Stimmenzählung); dessen eigenes
 * Off kommt wieder frühestens knapp dahinter.
 */
export class RestrikeTimes {
  /** Anschlagszeit je Ton und, sobald ausgegeben, die Zeit seines (verschobenen) Note-Off. */
  private readonly at = new Map<number, { struck: number; off?: number }>();

  struck(midi: number, time: number): void {
    this.at.set(midi, { struck: time });
  }

  /** Zeit für das Note-Off von `midi`, geplant zur Audiozeit `time` (das erste nach dem Neu-Anschlag). */
  offTime(midi: number, time: number): number {
    const e = this.at.get(midi);
    if (!e || e.off !== undefined) return time;
    e.off = releaseAfter(time, e.struck);
    return e.off;
  }

  /**
   * Zeit für das Note-On von `midi`, geplant zur Audiozeit `time`: nie vor dem Off des Neu-Anschlags (verbraucht ihn).
   * Wird es verschoben, gilt es selbst als Neu-Anschlag: sein eigenes Off kann noch vor der neuen Zeit geplant sein und
   * folgt dann knapp dahinter (arpUp16, Wechsel C → C7 im Fenster: sonst lag das On hinter seinem Off und hing).
   */
  onTime(midi: number, time: number): number {
    const e = this.at.get(midi);
    if (e?.off === undefined) return time;
    const t = Math.max(time, e.off);
    if (t > time) this.at.set(midi, { struck: t });
    else this.at.delete(midi);
    return t;
  }

  clear(): void {
    this.at.clear();
  }
}
