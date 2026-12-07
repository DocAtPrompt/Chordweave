/** „Zuletzt geöffnet“: Pfade, neueste zuerst, höchstens `RECENT_MAX`. */

export const RECENT_MAX = 10;

export function addRecent(list: readonly string[], path: string): string[] {
  return [path, ...list.filter((p) => p !== path)].slice(0, RECENT_MAX);
}

export function removeRecent(list: readonly string[], path: string): string[] {
  return list.filter((p) => p !== path);
}

/** Liest die gespeicherte Liste; Unlesbares ergibt eine leere Liste. */
export function parseRecent(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((p): p is string => typeof p === "string" && p.length > 0).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function parentName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : "";
}

/** Anzeigenamen: Dateiname, bei gleichen Namen mit Ordner („Lied.chordweave — Demos“). */
export function recentLabels(list: readonly string[]): string[] {
  const names = list.map(baseName);
  return list.map((p, i) => (names.filter((n) => n === names[i]).length > 1 ? `${names[i]} — ${parentName(p)}` : names[i]));
}
