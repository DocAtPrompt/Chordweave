import * as Tone from "tone";
import {
  ElectricPiano, SampleLoader, Scheduler, Soundfont, SplendidGrandPiano,
  type LoadProgress, type Smplr, type SmplrPreset, type StopFn, type Storage,
} from "smplr";
import { distinctSampleCount, okOnlyStorage, samplesAvailable } from "./sampleLoading";
import { PREVIEW_CUT_SECONDS, type InstrumentSink } from "./sink";

export type SampleId = "piano" | "rhodes" | "wurli" | "acoustic" | "eguitar" | "strings" | "drawbar";

/** Sample-Instrument; Name über i18n (`instruments.<id>`), Gruppe als ID wie `InstrumentGroup`. */
interface SampleDef {
  group: "keys" | "strings";
  strum: boolean;
  /** Pegelanpassung an die Synth-Presets (per Offline-Render gemessen, Ziel-RMS ≈ 0,025). */
  gain: number;
  create: (ctx: BaseAudioContext, options: SampleOptions) => Smplr;
}

interface SampleOptions {
  destination: AudioNode;
  storage: Storage;
  loader: SampleLoader;
  onLoadProgress: (p: LoadProgress) => void;
  scheduler?: ReturnType<typeof Scheduler>;
}

const soundfont = (instrument: string) => (ctx: BaseAudioContext, o: SampleOptions) =>
  Soundfont(ctx, { ...o, instrument, kit: "MusyngKite" } as Parameters<typeof Soundfont>[1]);

export const SAMPLE_INSTRUMENTS: Record<SampleId, SampleDef> = {
  piano: { group: "keys", strum: false, gain: 0.42, create: (ctx, o) => SplendidGrandPiano(ctx, o as never) },
  rhodes: { group: "keys", strum: false, gain: 0.5, create: soundfont("electric_piano_1") },
  wurli: {
    group: "keys",
    strum: false,
    gain: 0.42,
    create: (ctx, o) => ElectricPiano(ctx, { ...o, instrument: "WurlitzerEP200" } as never),
  },
  acoustic: { group: "strings", strum: true, gain: 1.1, create: soundfont("acoustic_guitar_steel") },
  eguitar: { group: "strings", strum: true, gain: 1.3, create: soundfont("electric_guitar_clean") },
  strings: { group: "strings", strum: false, gain: 0.55, create: soundfont("string_ensemble_1") },
  drawbar: { group: "strings", strum: false, gain: 0.45, create: soundfont("drawbar_organ") },
};

export const SAMPLE_CACHE = "chord-progressions-samples";
/** Offline wird alles sofort terminiert, damit smplr keine Echtzeit-Timer braucht. */
const OFFLINE_LOOKAHEAD_MS = 1e9;

const sampleStorage: Storage = okOnlyStorage(
  (url) => fetch(url),
  typeof caches === "undefined" ? null : () => caches.open(SAMPLE_CACHE),
);

/** SampleLoader, der mitzählt, wie viele Samples wirklich dekodiert wurden (smplr zählt Fehler als geladen). */
function countingLoader(ctx: BaseAudioContext): { loader: SampleLoader; stats: { loaded: number; total: number } } {
  const inner = SampleLoader(ctx, { storage: sampleStorage });
  const stats = { loaded: 0, total: 0 };
  const loader = {
    async load(json: SmplrPreset, options?: Parameters<SampleLoader["load"]>[1]) {
      const buffers = await inner.load(json, options as never);
      stats.total = distinctSampleCount(json);
      stats.loaded = buffers.size;
      return buffers;
    },
  } as SampleLoader;
  return { loader, stats };
}

export class SampleSink implements InstrumentSink {
  private readonly stops = new Map<number, StopFn[]>();
  /** Eigene stopId je Anschlag; smplr nimmt sonst die Tonhöhe und stoppt alle gleichen Töne. */
  private seq = 0;
  /** Stopp-Funktionen der Vorhör-Töne (getrennt von der Wiedergabe). */
  private previewStops: StopFn[] = [];
  /** Gain-Knoten der Vorhör-Stimmen (Velocity und Hüllkurve) für den kurzen Ausklang beim Abbrechen. */
  private previewGains: GainNode[] = [];
  /** Vorhör-Töne mit kurzem ampRelease angeschlagen (Rückfall ohne Zugriff auf die Gain-Knoten). */
  private previewShortRelease = false;
  /** Zeitpunkt des letzten Vorhör-Anschlags (Strum). */
  private previewAttackEnd = 0;

  constructor(
    private readonly inst: Smplr,
    private readonly ctx: BaseAudioContext,
    private readonly trim: GainNode,
  ) {}

  noteOn(midi: number, velocity: number, time: number): void {
    const stop = this.inst.start({ note: midi, velocity: Math.round(velocity * 127), time, stopId: ++this.seq });
    const list = this.stops.get(midi) ?? [];
    list.push(stop);
    this.stops.set(midi, list);
  }

  noteOff(midi: number, time: number): void {
    const list = this.stops.get(midi);
    const stop = list?.shift();
    if (list && !list.length) this.stops.delete(midi);
    stop?.(time);
  }

  allOff(): void {
    // Auch noch nicht erklungene, bereits geplante Anschläge abbrechen.
    for (const list of this.stops.values()) for (const stop of list) stop();
    this.stops.clear();
    this.previewStops = [];
    this.previewGains = [];
    this.inst.stop();
  }

  /**
   * Vorhören mit der normalen Release-Zeit des Instruments (natürliches Ende nach `seconds`). smplr legt die
   * Release-Zeit beim Anschlag fest; damit ein Abbrechen durch den nächsten Akkord trotzdem kurz ausklingt, werden
   * die Gain-Knoten der Vorhör-Stimmen erfasst (siehe captureGains) und beim Abbrechen selbst auf 0 gerampt.
   */
  preview(midis: number[], seconds = 1.2, strum = 0): void {
    this.stopPreview();
    const now = this.ctx.currentTime;
    this.previewAttackEnd = now + Math.max(0, midis.length - 1) * strum;
    const strike = (ampRelease?: number) => {
      midis.forEach((m, i) => {
        const ev = { note: m, velocity: 100, time: now + i * strum, duration: seconds, stopId: ++this.seq };
        this.previewStops.push(this.inst.start(ampRelease === undefined ? ev : { ...ev, ampRelease }));
      });
    };
    const gains = captureGains(this.inst, this.ctx, () => strike());
    if (gains) {
      this.previewGains = gains;
      this.previewShortRelease = false;
    } else {
      // Rückfall: kurzer Ausklang auch am natürlichen Ende.
      strike(PREVIEW_CUT_SECONDS);
      this.previewShortRelease = true;
    }
  }

  /** Vorhören mit ≈ 30 ms Ausklang beenden, auch einen laufenden natürlichen Ausklang; idempotent. */
  stopPreview(): void {
    const now = this.ctx.currentTime;
    if (this.previewShortRelease) {
      for (const stop of this.previewStops) stop(now);
    } else {
      const end = now + PREVIEW_CUT_SECONDS;
      // Zuerst stoppen (smplr plant dabei die Hüllkurve mit der Release-Zeit des Anschlags neu und beendet die
      // Quelle danach), dann alle Gains der Stimmen ab jetzt linear auf 0 – das überschreibt diese Planung.
      // Bereits beendete Stimmen ignorieren den Stopp; ihre Knoten sind getrennt, die Rampe ist wirkungslos.
      // Noch nicht angeschlagene Strum-Töne: Stopp frühestens zu ihrem Anschlag; die Rampe hält sie stumm (ihre
      // geplante Hüllkurve wird verworfen).
      for (const stop of this.previewStops) stop(Math.max(end, this.previewAttackEnd));
      for (const g of this.previewGains) {
        const p = g.gain;
        p.cancelScheduledValues(now);
        p.setValueAtTime(p.value, now);
        p.linearRampToValueAtTime(0, end);
      }
    }
    this.previewStops = [];
    this.previewGains = [];
  }

  dispose(): void {
    this.inst.dispose();
    this.trim.disconnect();
  }
}

/**
 * Führt `strike` aus und liefert die Gain-Knoten, die smplr dabei für neue Stimmen anlegt; null, wenn sich der
 * Kontext des Instruments nicht tauschen lässt (dann wurde `strike` nicht ausgeführt). smplr legt Stimmen innerhalb
 * seines Lookaheads synchron über `inst.context` an (je Stimme ein Velocity-Gain und die Hüllkurve) – der Kontext
 * wird dafür kurz durch einen Stellvertreter ersetzt, der createGain mitschreibt, und danach wiederhergestellt.
 * Abhängig vom Aufbau von smplr 1.x; ohne Erfolg greift der Rückfall mit kurzem ampRelease.
 * Strum: Anschläge mit späterer Startzeit legt smplr nur innerhalb von LOOKAHEAD_MS_DEFAULT (200 ms) synchron an,
 * spätere erst per Timer – deren Gains würden nicht erfasst. Der längste Vorhör-Strum (6 Saiten × STRUM_MS, also
 * 5 × 15 = 75 ms) liegt darunter (Test in samples.test.ts).
 */
export function captureGains(inst: Smplr, ctx: BaseAudioContext, strike: () => void): GainNode[] | null {
  const holder = inst as unknown as { context: BaseAudioContext };
  const original = holder.context;
  const gains: GainNode[] = [];
  const proxy = new Proxy(ctx, {
    get(target, prop) {
      if (prop === "createGain") {
        return () => {
          const g = target.createGain();
          gains.push(g);
          return g;
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      // Native Methoden brauchen den echten Kontext als this.
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  try {
    holder.context = proxy;
  } catch {
    return null;
  }
  if (holder.context !== proxy) return null;
  try {
    strike();
  } finally {
    holder.context = original;
  }
  return gains;
}

/** Lädt ein Sample-Instrument in den aktiven Tone-Kontext; wirft, wenn zu wenige Samples geladen wurden. */
export async function loadSampleInstrument(
  id: SampleId,
  destination: AudioNode,
  onProgress: (fraction: number) => void = () => {},
): Promise<SampleSink> {
  const ctx = Tone.getContext().rawContext as unknown as BaseAudioContext;
  const offline = typeof OfflineAudioContext !== "undefined" && Tone.getContext() instanceof Tone.OfflineContext;
  const trim = ctx.createGain();
  trim.gain.value = SAMPLE_INSTRUMENTS[id].gain;
  trim.connect(destination);
  const { loader, stats } = countingLoader(ctx);
  let inst: Smplr | null = null;
  try {
    inst = SAMPLE_INSTRUMENTS[id].create(ctx, {
      destination: trim,
      storage: sampleStorage,
      loader,
      onLoadProgress: (p: LoadProgress) => onProgress(p.total ? p.loaded / p.total : 0),
      scheduler: offline ? Scheduler(ctx, { lookaheadMs: OFFLINE_LOOKAHEAD_MS }) : undefined,
    });
    await inst.ready;
    if (!samplesAvailable(stats.loaded, stats.total)) {
      throw new Error(`Samples für ${id} nicht verfügbar (${stats.loaded}/${stats.total})`);
    }
    return new SampleSink(inst, ctx, trim);
  } catch (err) {
    try {
      inst?.dispose();
    } finally {
      trim.disconnect();
    }
    throw err;
  }
}
