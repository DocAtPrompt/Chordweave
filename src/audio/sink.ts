import type { NoteSink } from "../transport/sink";

/** Klangerzeuger, der live und offline gleich angesteuert wird. */
export interface InstrumentSink extends NoteSink {
  /** Vorhören; `strum` = Abstand aufeinanderfolgender Töne in Sekunden (in der übergebenen Reihenfolge, 0 = Blockakkord; der Synth spielt immer als Block). */
  preview(midis: number[], seconds?: number, strum?: number): void;
  /** Laufendes Vorhören mit kurzem Ausklang (PREVIEW_CUT_SECONDS) beenden; Wiedergabe und Live-Töne bleiben. */
  stopPreview(): void;
  dispose(): void;
}

/** Ausklang beim Abbrechen eines Vorhör-Akkords durch den nächsten (ein Akkord zur Zeit). */
export const PREVIEW_CUT_SECONDS = 0.03;
