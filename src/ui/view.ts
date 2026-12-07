/**
 * Ansicht der Werkbank: ein-/ausblendbare Bereiche und ihre Kürzel – rein.
 */
export type ViewArea = "palette" | "side" | "pattern";

/** Reihenfolge der Schalter und Kürzel 1–3. */
export const VIEW_AREAS: readonly ViewArea[] = ["palette", "side", "pattern"];

interface KeyLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Bereich zum Kürzel: ⌘⌥1/2/3 (Mac) bzw. Strg+Umschalt+1/2/3 (Windows/Linux), geprüft über `event.code` (⌥ bzw.
 * Umschalt ändern `event.key`). ⌥1–7 allein ist im Tastatur-Spiel belegt (Zwischendominante), ⌘1–3 belegt der
 * Browser, Strg+Alt ist unter Windows AltGr.
 */
export function viewShortcut(e: KeyLike, mac: boolean): ViewArea | null {
  const mods = mac
    ? e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey
    : e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
  if (!mods) return null;
  const n = /^Digit([1-3])$/.exec(e.code)?.[1];
  return n ? VIEW_AREAS[Number(n) - 1] : null;
}

/** Felder, in denen Tastatur-Kürzel nicht gelten (App.svelte und Menü der Desktop-App prüfen dasselbe). */
export const FIELD_SELECTOR = "input, select, textarea, [contenteditable]";
