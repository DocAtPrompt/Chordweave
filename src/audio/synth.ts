import * as Tone from "tone";
import { PREVIEW_CUT_SECONDS, type InstrumentSink } from "./sink";
import { VoiceCounter } from "./voices";

export type SynthPresetId = "keys" | "pad" | "pluck" | "bass" | "organ" | "chip" | "lead";

type AnySynth = Tone.PolySynth<Tone.Synth> | Tone.PolySynth<Tone.FMSynth> | Tone.PolySynth<Tone.MonoSynth>;

/** Synth-Preset; Name über i18n (`instruments.<id>`). */
interface Preset {
  volume: number;
  create: () => AnySynth;
}

export const SYNTH_PRESETS: Record<SynthPresetId, Preset> = {
  keys: {
    volume: -10,
    create: () =>
      new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3,
        modulationIndex: 2,
        envelope: { attack: 0.005, decay: 1.2, sustain: 0.25, release: 1 },
      }),
  },
  pad: {
    volume: -10,
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "fatsawtooth", count: 3, spread: 30 },
        envelope: { attack: 0.6, decay: 0.5, sustain: 0.8, release: 2 },
      }),
  },
  pluck: {
    volume: -8,
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.002, decay: 0.4, sustain: 0, release: 0.3 },
      }),
  },
  bass: {
    volume: -12,
    create: () =>
      new Tone.PolySynth(Tone.MonoSynth, {
        oscillator: { type: "sawtooth" },
        filter: { Q: 2, type: "lowpass" },
        filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.4, baseFrequency: 200, octaves: 2.5 },
        envelope: { attack: 0.01, decay: 0.3, sustain: 0.6, release: 0.4 },
      }),
  },
  organ: {
    volume: -21,
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "custom", partials: [1, 0.6, 0.3, 0.2, 0.1] },
        envelope: { attack: 0.01, decay: 0.1, sustain: 1, release: 0.1 },
      }),
  },
  chip: {
    volume: -18,
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "square" },
        envelope: { attack: 0.001, decay: 0.1, sustain: 0.5, release: 0.05 },
      }),
  },
  /**
   * Melodie (Vorgabe der Melodiespur): weicher, gehaltener Ton (Grundton mit wenigen Obertönen, Sustain für lange Töne,
   * kurzer Einschwinger). Pegel per Offline-Render gemessen (2026-10-18, über Ausgangskette und Melodie-Bus bei
   * Lautstärke 0,5): Einzelton G4–C6 RMS ≈ 0,022–0,030 (Ziel ≈ 0,025), also etwa so laut wie ein gehaltener Akkord der
   * anderen Presets (Pad C-Dur ≈ 0,030, Orgel ≈ 0,021); als Akkordklang C-Dur ≈ 0,042. Zum Vergleich „pluck“ als
   * Einzelton ≈ 0,0035 (zu leise für die Melodie).
   */
  lead: {
    volume: -13,
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "custom", partials: [1, 0.35, 0.18, 0.08, 0.04] },
        envelope: { attack: 0.012, decay: 0.3, sustain: 0.7, release: 0.35 },
      }),
  },
};

const freq = (midi: number) => Tone.Frequency(midi, "midi").toFrequency();

export class SynthSink implements InstrumentSink {
  private readonly synth: AnySynth;
  /** Kontext, in dem der Synth erzeugt wurde (live oder offline). */
  private readonly ctx = Tone.getContext();
  /**
   * Eigene, abbrechbare Timer statt der nicht abbrechbaren Zukunfts-Timer des PolySynth, je ID mit Zeit und Vorgang (in
   * der Reihenfolge des Anlegens).
   */
  private readonly pending = new Map<number, { time: number; fn: () => void }>();
  private readonly voices = new VoiceCounter();

  /**
   * Eigener Synth fürs Vorhören (beim ersten Vorhören angelegt): er trägt nur Vorhör-Stimmen, deshalb darf er per
   * releaseAll gelöst werden (auch Stimmen im Ausklang, die per triggerRelease nicht mehr erreichbar wären), und die
   * kurze Release-Zeit beim Abbrechen berührt weder Wiedergabe noch Live-Spiel.
   */
  private previewSynth: AnySynth | null = null;
  private previewTimer: number | null = null;

  constructor(
    private readonly preset: SynthPresetId,
    private readonly destination: Tone.InputNode,
  ) {
    const p = SYNTH_PRESETS[preset];
    this.synth = p.create();
    this.synth.volume.value = p.volume;
    this.synth.connect(destination);
  }

  private previewInstrument(): AnySynth {
    if (!this.previewSynth) {
      const p = SYNTH_PRESETS[this.preset];
      this.previewSynth = p.create();
      this.previewSynth.volume.value = p.volume;
      this.previewSynth.connect(this.destination);
    }
    return this.previewSynth;
  }

  /**
   * Alle Stimmen des Vorhör-Synths lösen; mit `release` (Sekunden) statt der Release-Zeit des Presets – auch solche,
   * die schon ausklingen. Nur releaseAll: einzelne triggerRelease träfen nach einem releaseAll womöglich eine
   * bereits gelöste Stimme gleicher Tonhöhe (Tone markiert sie dort nicht als gelöst).
   */
  private releasePreview(release?: number): void {
    if (this.previewTimer !== null) this.ctx.clearTimeout(this.previewTimer);
    this.previewTimer = null;
    const synth = this.previewSynth;
    if (!synth || !synth.activeVoices) return;
    // Envelope.triggerRelease liest die Release-Zeit beim Aufruf (Zeitpunkt jetzt → sofort ausgeführt).
    const normal = release === undefined ? null : synth.get().envelope.release;
    if (release !== undefined) synth.set({ envelope: { release } });
    try {
      synth.releaseAll(this.ctx.now());
    } finally {
      if (normal !== null) synth.set({ envelope: { release: normal } });
    }
  }

  /**
   * Führt fn sofort aus, wenn time im Lookahead liegt, sonst über einen von allOff() löschbaren Timer. Vorgänge laufen
   * in der Reihenfolge ihrer Zeit: Tones Kontext-Timer feuern erst beim nächsten Tick des Workers (bis ≈ 50 ms nach
   * ihrer Zeit) – ein sofort ausgeführter Vorgang führt deshalb zuerst die noch ausstehenden mit früherer bzw. gleicher
   * Zeit aus. Sonst überholte ein Release den noch nicht gefeuerten Anschlag derselben Tonhöhe (Neu-Anschlag nach dem
   * Neustart, Loslassen bzw. Legato-Wechsel ≥ 11 ms danach), fand keinen offenen Anschlag, und der Ton hing.
   */
  private at(time: number, fn: () => void): void {
    const delay = time - this.ctx.now();
    if (delay <= 0) {
      this.runPending(time);
      fn();
      return;
    }
    const id = this.ctx.setTimeout(() => {
      // Schon ausgeführt bzw. verworfen (runPending, allOff): Tone ruft die fälligen Timeouts eines Ticks über eine
      // Kopie auf – ein im selben Tick gelöschter feuert trotzdem (sonst doppelter Anschlag, eine Stimme hinge).
      if (!this.pending.delete(id)) return;
      fn();
    }, delay);
    this.pending.set(id, { time, fn });
  }

  /** Noch ausstehende Vorgänge bis einschließlich `time` jetzt ausführen, nach Zeit (gleiche Zeit: wie angelegt). */
  private runPending(time: number): void {
    if (!this.pending.size) return;
    const due = [...this.pending].filter(([, p]) => p.time <= time).sort((a, b) => a[1].time - b[1].time);
    for (const [id, p] of due) {
      this.ctx.clearTimeout(id);
      this.pending.delete(id);
      p.fn();
    }
  }

  private attack(midi: number, time: number, velocity: number): void {
    this.synth.triggerAttack(freq(midi), time, velocity);
    this.voices.attack(midi);
  }

  private release(midi: number, time: number): void {
    // Ohne offenen Anschlag (z. B. nach allOff) nichts lösen, sonst träfe es eine fremde Stimme.
    if (this.voices.release(midi)) this.synth.triggerRelease(freq(midi), time);
  }

  noteOn(midi: number, velocity: number, time: number): void {
    this.at(time, () => this.attack(midi, time, velocity));
  }

  noteOff(midi: number, time: number): void {
    this.at(time, () => this.release(midi, time));
  }

  allOff(): void {
    for (const id of this.pending.keys()) this.ctx.clearTimeout(id);
    this.pending.clear();
    // releaseAll() markiert Stimmen nicht als losgelassen: jede offene Stimme einzeln lösen.
    const now = this.ctx.now();
    for (const [m, count] of this.voices.drain()) {
      for (let i = 0; i < count; i++) this.synth.triggerRelease(freq(m), now);
    }
    this.synth.releaseAll();
    // Der Stopp bzw. Start der Wiedergabe beendet auch das Vorhören (mit dem Release des Presets).
    this.releasePreview();
  }

  /**
   * Vorhören als Blockakkord; `strum` wird bewusst ignoriert: PolySynth.triggerAttack mit Zukunftszeit plant über
   * einen nicht abbrechbaren Kontext-Timer, und releaseAll löst nur schon aktive Stimmen – ein Abbruch während des
   * Schlagens hinterließe hängende Töne. (Alle Synth-Presets haben ohnehin `strum: false`, siehe instruments.ts.)
   */
  preview(midis: number[], seconds = 1.2, _strum = 0): void {
    // Ein Akkord zur Zeit: ein noch klingendes Vorhören zuerst beenden.
    this.stopPreview();
    const synth = this.previewInstrument();
    const now = this.ctx.now();
    for (const m of midis) synth.triggerAttack(freq(m), now, 0.8);
    const id = this.ctx.setTimeout(() => {
      if (this.previewTimer !== id) return;
      this.previewTimer = null;
      this.releasePreview();
    }, seconds + (now - this.ctx.now()));
    this.previewTimer = id;
  }

  stopPreview(): void {
    this.releasePreview(PREVIEW_CUT_SECONDS);
  }

  dispose(): void {
    this.allOff();
    this.synth.dispose();
    this.previewSynth?.dispose();
  }
}
