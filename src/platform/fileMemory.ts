/**
 * Gemerkte Projektdatei der Desktop-App (`chord-progressions:file`): Pfad und Prüfsumme des zuletzt gelesenen bzw.
 * geschriebenen Inhalts. Beim Start wird nur wieder dorthin gespeichert, wenn die Datei unverändert ist – sonst
 * überschriebe ⌘S eine außerhalb (anderes Gerät, Synchronisation) geänderte Datei mit dem älteren Autosave-Stand.
 */

export interface FileMemory {
  path: string;
  /** null = älteres Format (nur Pfad): ohne Vergleich verknüpfen. */
  hash: string | null;
}

export function serializeFileMemory(m: FileMemory): string {
  return JSON.stringify({ path: m.path, hash: m.hash });
}

/** Liest den gespeicherten Eintrag; ein reiner Pfad (älteres Format) ergibt `hash: null`. */
export function parseFileMemory(raw: string | null): FileMemory | null {
  if (!raw) return null;
  if (!raw.startsWith("{")) return { path: raw, hash: null };
  try {
    const v = JSON.parse(raw) as { path?: unknown; hash?: unknown };
    if (typeof v.path !== "string" || !v.path) return null;
    return { path: v.path, hash: typeof v.hash === "string" && v.hash ? v.hash : null };
  } catch {
    return null;
  }
}

/**
 * Was beim Start mit der gemerkten Datei geschieht: `link` = wieder Speicherziel, `missing` = Datei fehlt,
 * `changed` = Inhalt weicht von der gemerkten Prüfsumme ab (nicht still verknüpfen).
 */
export function restoreDecision(m: FileMemory, exists: boolean, currentHash: string | null): "link" | "missing" | "changed" {
  if (!exists) return "missing";
  if (m.hash !== null && currentHash !== m.hash) return "changed";
  return "link";
}
