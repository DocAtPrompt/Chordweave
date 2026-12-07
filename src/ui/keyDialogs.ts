// Rechtsklick-Menü und Dialoge zu Tonartwechseln in der Timeline – reine Hilfen.
import type { MessageKey } from "../i18n/types";
import type { KeyChangeMode } from "../store/project.svelte";
import { chroma, effectiveSemis, keysEqual, type Key } from "../theory";

/** Grenzen und Standard von „Auswahl transponieren …“. */
export const MIN_SEMIS = -11;
export const MAX_SEMIS = 11;
export const DEFAULT_SEMIS = 2;

/** Eingabe der Halbtöne: gerundet, auf −11 … +11 begrenzt; ungültig → Standard. */
export function clampSemitones(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SEMIS;
  return Math.max(MIN_SEMIS, Math.min(MAX_SEMIS, Math.round(n)));
}

/** Halbtöne mit Vorzeichen: „+2“, „−5“ (typografisches Minus), „0“. */
export function signedSemis(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
}

/** Verschiebung beim Transponieren eines Abschnitts: kürzester Weg von der alten zur neuen Tonika (±6). */
export function sectionShift(from: Key, to: Key): number {
  return effectiveSemis(chroma(to.tonic) - chroma(from.tonic));
}

/**
 * Hinweis im Dialog „Tonart ab hier …“ (Texte `keyChanges.keyDialog.*Hint`): gleiche Tonart → „unchanged“; beim
 * Transponieren ohne Verschiebung entweder nur eine andere Schreibweise der Tonika (C♯ → D♭: „respell“) oder derselbe
 * Grundton mit anderer Skala – dann wirkt es wie neu deuten.
 */
export function keyChangeHint(from: Key, to: Key, mode: KeyChangeMode): "unchanged" | "reinterpret" | "transpose" | "respell" {
  if (keysEqual(from, to)) return "unchanged";
  if (mode === "reinterpret") return "reinterpret";
  if (sectionShift(from, to) !== 0) return "transpose";
  return from.tonic === to.tonic ? "reinterpret" : "respell";
}

export type TimelineMenuEntry = "keyFromHere" | "remove" | "meterFromHere" | "removeMeter" | "transpose" | "clearChord";

/** Text-Schlüssel der Menüeinträge (Tonart: `keyChanges.menu.*`, Taktart: `meters.menu.*`). */
export const MENU_TEXT: Record<TimelineMenuEntry, MessageKey> = {
  keyFromHere: "keyChanges.menu.keyFromHere",
  remove: "keyChanges.menu.remove",
  meterFromHere: "meters.menu.meterFromHere",
  removeMeter: "meters.menu.removeMeter",
  transpose: "keyChanges.menu.transpose",
  clearChord: "melodyInput.menu.clearChord",
};

/**
 * Einträge des Rechtsklick-Menüs: „Tonartwechsel entfernen“ nur bei Tonartwechsel, „Taktartwechsel entfernen“ nur bei
 * Taktartwechsel am Akkord.
 */
export function timelineMenuEntries(hasKeyChange: boolean, hasMeterChange = false, isChord = false): TimelineMenuEntry[] {
  return [
    "keyFromHere",
    ...(hasKeyChange ? (["remove"] as const) : []),
    "meterFromHere",
    ...(hasMeterChange ? (["removeMeter"] as const) : []),
    "transpose",
    // „Akkord entfernen, Melodie behalten“ nur an einem Akkord, nicht an einem N.C.
    ...(isChord ? (["clearChord"] as const) : []),
  ];
}

/**
 * Tasten bei offenem Rechtsklick-Menü: nur Tab (verlässt das Menü), Enter und Leertaste (lösen den Eintrag aus bzw.
 * stoppen die Aufnahme) sowie ⌘S/Strg+S (Speichern ändert die Folge nicht; abgefangen öffnete der Browser „Seite
 * speichern unter …“) gehen an die App weiter; alle übrigen Kürzel (Entf, 1–7, ⌘Z …) fängt das Menü ab, damit sie
 * nicht die Folge hinter dem Menü ändern.
 */
export function menuKeyPassesThrough(key: string, mods: { meta?: boolean; ctrl?: boolean } = {}): boolean {
  if ((mods.meta || mods.ctrl) && key.toLowerCase() === "s") return true;
  return key === "Tab" || key === "Enter" || key === " ";
}

const MENU_MARGIN = 4;

/**
 * Lage eines Menüs (position: fixed) am Punkt x/y: passt es unten nicht ins Fenster, öffnet es nach oben (Unterkante
 * am Punkt); rechts zu wenig Platz → nach links geschoben; nie über den oberen bzw. linken Rand hinaus.
 */
export function placeMenu(x: number, y: number, width: number, height: number, viewWidth: number, viewHeight: number): { left: number; top: number } {
  const left = x + width > viewWidth - MENU_MARGIN ? Math.max(MENU_MARGIN, viewWidth - MENU_MARGIN - width) : x;
  const top = y + height > viewHeight - MENU_MARGIN ? Math.max(MENU_MARGIN, y - height) : y;
  return { left, top };
}
