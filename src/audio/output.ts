import * as Tone from "tone";
import { BASE_DB, masterDb, partDb } from "./level";

/** Gemeinsame Ausgangskette (Lautstärke, Hall) im beim Erzeugen aktiven Tone-Kontext. */
export class OutputChain {
  readonly input = new Tone.Gain(1);
  private readonly volume = new Tone.Volume(BASE_DB);
  private readonly reverb = new Tone.Reverb({ decay: 2.5, wet: 0.2 });

  constructor() {
    this.input.chain(this.volume, this.reverb, Tone.getDestination());
  }

  /** Master-Lautstärke 0–1 (Regler; 0,5 = Grundpegel), mit kurzer Rampe gegen Knacksen. */
  setLevel(level: number): void {
    const db = masterDb(level);
    if (db === -Infinity) this.volume.volume.rampTo(-100, 0.05);
    else this.volume.volume.rampTo(db, 0.05);
  }

  /** Erfüllt, sobald die Hall-Impulsantwort berechnet ist. */
  get ready(): Promise<void> {
    return this.reverb.ready;
  }

  /** Nativer Eingangsknoten für Bibliotheken ohne Tone-Knoten (smplr). */
  get nativeInput(): AudioNode {
    return this.input.input as unknown as AudioNode;
  }

  dispose(): void {
    this.input.dispose();
    this.volume.dispose();
    this.reverb.dispose();
  }
}

/**
 * Eigener Pegel eines Teils (Melodie) vor der gemeinsamen Ausgangskette: Instrumente des Teils spielen in `input`, der
 * Bus führt mit eigener Lautstärke in `dest` (Eingang der Ausgangskette; Hall und Master gemeinsam).
 */
export class PartBus {
  readonly input = new Tone.Gain(1);
  private readonly volume = new Tone.Volume(0);

  constructor(dest: Tone.InputNode, level = 0.5) {
    this.input.chain(this.volume, dest);
    this.volume.volume.value = Math.max(-100, partDb(level));
  }

  /** Lautstärke 0–1 (0,5 = unverändert), mit kurzer Rampe gegen Knacksen. */
  setLevel(level: number): void {
    this.volume.volume.rampTo(Math.max(-100, partDb(level)), 0.05);
  }

  /** Nativer Eingangsknoten für Bibliotheken ohne Tone-Knoten (smplr). */
  get nativeInput(): AudioNode {
    return this.input.input as unknown as AudioNode;
  }

  dispose(): void {
    this.input.dispose();
    this.volume.dispose();
  }
}
