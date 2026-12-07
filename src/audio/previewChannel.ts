// Gemeinsamer Vorhör-Kanal: ein Akkord zur Zeit. Reine Ablaufsteuerung ohne Audio – die Ausgabe (Browser-Klang,
// MIDI-Out, Trigger der Eingabe) kommt von außen.

export interface PreviewOutputs {
  /** Vorhör-Töne anschlagen; sie enden nach `seconds` von selbst (mit dem normalen Ausklang). */
  sound(notes: number[], seconds: number, strum: number): void;
  /**
   * Vorhören beenden (kurzer Ausklang), auch einen noch laufenden natürlichen Ausklang; ohne Vorhören wirkungslos.
   * Muss idempotent sein: der Kanal ruft es immer, statt selbst über das Ende zu buchen (die Ausgänge kennen ihre
   * Töne – z. B. kann der Note-Off-Timer von MIDI-Out knapp nach der nominellen Dauer feuern).
   */
  cut(): void;
  /** Gehaltene Trigger beenden (Tastatur, Zone, Pads, Pattern-Schalter). */
  releaseTriggers(): void;
}

export class PreviewChannel {
  constructor(private readonly out: PreviewOutputs) {}

  /** Neues Vorhören: gehaltene Trigger und ein laufendes Vorhören zuerst beenden. */
  play(notes: number[], seconds: number, strum = 0): void {
    this.out.releaseTriggers();
    this.out.cut();
    this.out.sound(notes, seconds, strum);
  }

  /** Ein Trigger beginnt: laufendes Vorhören beenden. */
  stop(): void {
    this.out.cut();
  }
}
