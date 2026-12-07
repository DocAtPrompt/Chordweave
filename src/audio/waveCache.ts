import * as Tone from "tone";

/**
 * Zwischenspeicher der Wellenformen von Tone.js (`Oscillator._periodicWaveCache`, Tone 15.1.22): Oszillatoren mit
 * eigenen Obertönen („custom“, z. B. die Presets „lead“ und „organ“) bekommen eine `PeriodicWave`, die Tone einmal
 * anlegt und dann für **alle** Audio-Kontexte wiederverwendet. Beim WAV-Export (Offline-Kontext 44,1 kHz) klang eine im
 * Live-Kontext (meist 48 kHz) angelegte Wellenform um das Verhältnis der Abtastraten verstimmt – 44,1/48 ≈ −147 Cent
 * (gemessen −145 Cent: Melodie „Lead“ einen Halbton zu tief); umgekehrt hätte eine offline angelegte Wellenform live zu
 * hoch geklungen. Hängt an Tone-Interna – bei einem Tone-Update `waveCache.test.ts` prüfen.
 */
interface WaveCacheOwner {
  _periodicWaveCache: unknown[];
}

/** Der Zwischenspeicher von Tone.js, null, wenn es ihn (nach einem Update) so nicht mehr gibt. */
export function waveCacheOwner(): WaveCacheOwner | null {
  const owner = Tone.Oscillator as unknown as Partial<WaveCacheOwner>;
  return Array.isArray(owner._periodicWaveCache) ? (owner as WaveCacheOwner) : null;
}

/**
 * Führt fn (Offline-Rendern) mit einem eigenen, leeren Zwischenspeicher aus: Wellenformen werden im Offline-Kontext neu
 * angelegt und danach verworfen, der Stand des Live-Kontexts bleibt (auch bei einem Fehler).
 */
export async function withOwnWaveCache<T>(owner: WaveCacheOwner | null, fn: () => Promise<T>): Promise<T> {
  if (!owner) return fn();
  const saved = owner._periodicWaveCache;
  owner._periodicWaveCache = [];
  try {
    return await fn();
  } finally {
    owner._periodicWaveCache = saved;
  }
}
