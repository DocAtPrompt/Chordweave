/** Obergrenze für die Länge eines WAV-Exports (Speicher für den Offline-Puffer). */
export const MAX_WAV_SECONDS = 15 * 60;

/** Erwarteter Fehler beim WAV-Export: leerer Bereich oder zu lang (Text über i18n/format/validation.ts). */
export class WavExportError extends Error {
  constructor(readonly code: "nothing" | "tooLong") {
    super(code);
  }
}

/** Gesamtdauer des Renderings; wirft bei leerem Bereich oder zu langem Export. */
export function wavDuration(musicSeconds: number, tailSeconds: number): number {
  if (!(musicSeconds > 0)) throw new WavExportError("nothing");
  const total = musicSeconds + (Number.isFinite(tailSeconds) ? Math.max(0, tailSeconds) : 0);
  if (total > MAX_WAV_SECONDS) throw new WavExportError("tooLong");
  return total;
}
