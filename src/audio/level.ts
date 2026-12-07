/** Grundpegel der Ausgangskette (dB). */
export const BASE_DB = -10;

/**
 * Master-Lautstärke (Regler 0–1) → Pegel in dB: 0,5 = Grundpegel (−10 dB), 1 = +6 dB darüber, 0 = stumm
 * (linear im Verstärkungsfaktor: Faktor 2·v).
 */
export function masterDb(level: number): number {
  const v = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0.5;
  if (v < 0.001) return -Infinity;
  return BASE_DB + 20 * Math.log10(2 * v);
}

/**
 * Lautstärke eines Teils (Melodie; Regler 0–1) relativ zur Ausgangskette: 0,5 = unverändert (0 dB), 1 = +6 dB,
 * 0 = stumm – wie `masterDb`, nur ohne den Grundpegel.
 */
export function partDb(level: number): number {
  const db = masterDb(level);
  return db === -Infinity ? db : db - BASE_DB;
}
