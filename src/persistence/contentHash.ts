/**
 * Prüfsumme eines Dateitexts (FNV-1a, 32 Bit, über die UTF-8-Bytes) als 8 Hex-Ziffern. Erkennt, ob eine gemerkte
 * Projektdatei seit dem letzten Lesen/Schreiben außerhalb der App geändert wurde – kein Schutz gegen Absicht.
 */
export function contentHash(text: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
