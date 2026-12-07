/** Unter diesem Anteil geladener Samples gilt ein Instrument als nicht verfügbar. */
export const MIN_LOADED = 0.5;

/** Entscheidet anhand tatsächlich dekodierter Samples, ob ein Instrument brauchbar ist. */
export function samplesAvailable(loaded: number, total: number): boolean {
  return total > 0 && loaded / total >= MIN_LOADED;
}

/** Anzahl verschiedener Samples eines smplr-Presets (so zählt auch der SampleLoader). */
export function distinctSampleCount(preset: { groups: { regions: { sample: string }[] }[] }): number {
  return new Set(preset.groups.flatMap((g) => g.regions.map((r) => r.sample))).size;
}

export interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
}

/**
 * Speicher für smplr: Treffer aus dem Cache, sonst Netz; nur erfolgreiche Antworten werden gecacht,
 * damit ein vorübergehender Fehler nicht dauerhaft hängen bleibt. Cache-Fehler fallen aufs Netz zurück.
 */
export function okOnlyStorage(
  fetchFn: (url: string) => Promise<Response>,
  openCache: (() => Promise<CacheLike>) | null,
): { fetch(url: string): Promise<Response> } {
  let cache: Promise<CacheLike | null> | null = null;
  const getCache = () => (cache ??= openCache ? openCache().catch(() => null) : Promise.resolve(null));
  return {
    async fetch(url) {
      const c = await getCache();
      if (c) {
        try {
          const hit = await c.match(url);
          if (hit) return hit;
        } catch {
          // Cache nicht lesbar: aus dem Netz laden.
        }
      }
      const response = await fetchFn(url);
      if (response.ok && c) {
        try {
          await c.put(url, response.clone());
        } catch {
          // Cache voll oder gesperrt: Antwort trotzdem verwenden.
        }
      }
      return response;
    },
  };
}
