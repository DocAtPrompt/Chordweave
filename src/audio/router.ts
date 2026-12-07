import type { NoteSink } from "../transport/sink";
import type { InstrumentSink } from "./sink";

/** Nachklingzeit, bevor ein ersetztes Instrument entsorgt wird. */
const DISPOSE_DELAY_MS = 4000;

/** Leitet Noten an das aktuelle Instrument weiter; tauscht Instrumente ohne hängende Töne. */
export class SinkRouter implements NoteSink {
  muted = false;

  /** keep: Instrumente, die zwischengespeichert sind und beim Wechsel nur verstummen statt entsorgt zu werden. */
  constructor(
    private current: InstrumentSink,
    private readonly keep: (sink: InstrumentSink) => boolean = () => false,
  ) {}

  /** Das Instrument, das gerade spielt. */
  get active(): InstrumentSink {
    return this.current;
  }

  set(next: InstrumentSink): void {
    const old = this.current;
    if (old === next) return;
    this.current = next;
    old.allOff();
    if (!this.keep(old)) setTimeout(() => old.dispose(), DISPOSE_DELAY_MS);
  }

  noteOn(midi: number, velocity: number, time: number): void {
    if (!this.muted) this.current.noteOn(midi, velocity, time);
  }

  noteOff(midi: number, time: number): void {
    this.current.noteOff(midi, time);
  }

  allOff(): void {
    this.current.allOff();
  }

  preview(midis: number[], seconds?: number, strum?: number): void {
    if (!this.muted) this.current.preview(midis, seconds, strum);
  }

  /** Auch stumm geschaltet: ein vorher begonnenes Vorhören soll enden. */
  stopPreview(): void {
    this.current.stopPreview();
  }
}
