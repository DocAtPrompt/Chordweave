import type { ScheduledNote } from "./events";
import type { NoteSink } from "./sink";

/** Teil der Wiedergabe mit eigenen Ausgängen und eigenem Stumm-Schalter. */
export type PlayPart = "chords" | "melody";

/** Ausgang, der seine Wiedergabe-Töne auch allein beenden kann (Stumm-Schalter während der Wiedergabe). */
export interface PartSink extends NoteSink {
  silence?(): void;
}

/**
 * Verteilt geplante Ereignisse auf die Ausgänge ihres Teils (Akkorde bzw. Melodie): Note-Ons eines stummen Teils
 * entfallen, Note-Offs gehen immer hinaus (kein hängender Ton, wenn mitten in einer Note stumm geschaltet wird).
 * Ohne eigene Melodie-Ausgänge spielt die Melodie über die der Akkorde.
 */
export class PartRouter {
  constructor(
    private readonly chords: readonly PartSink[],
    private readonly melody: readonly PartSink[] = [],
    private readonly muted: (part: PlayPart) => boolean = () => false,
  ) {}

  sinksOf(part: PlayPart): readonly PartSink[] {
    return part === "melody" && this.melody.length ? this.melody : this.chords;
  }

  dispatch(ev: Pick<ScheduledNote, "midi" | "velocity" | "type" | "melody">, time: number): void {
    const part: PlayPart = ev.melody ? "melody" : "chords";
    const sinks = this.sinksOf(part);
    if (ev.type === "on") {
      if (this.muted(part)) return;
      for (const s of sinks) s.noteOn(ev.midi, ev.velocity, time);
    } else {
      for (const s of sinks) s.noteOff(ev.midi, time);
    }
  }

  /** Alle Ausgänge beider Teile (jeder einmal), in der Reihenfolge Akkorde, Melodie. */
  all(): PartSink[] {
    return [...new Set([...this.chords, ...this.melody])];
  }

  /** Wiedergabe-Töne eines Teils beenden (`silence`, sonst `allOff`). */
  silence(part: PlayPart): void {
    for (const s of this.sinksOf(part)) {
      try {
        if (s.silence) s.silence();
        else s.allOff();
      } catch (err) {
        console.error("Stummschalten fehlgeschlagen", err);
      }
    }
  }
}
