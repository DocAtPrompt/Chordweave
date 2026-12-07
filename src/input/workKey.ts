// Arbeitstonart der Eingabe: Rücksetzen des Erkennungs-Trackers bei geänderter Tonart – rein.
import type { Key } from "../theory";

/**
 * Nächster Stand des gemerkten Paars Grundton/Skala und ob der Tracker zurückgesetzt wird: nur bei geändertem Paar
 * und nie während der Aufnahme (ein gehaltener Akkord würde mitten in der Aufnahme geteilt).
 */
export function trackerKeyStep(tracked: string | null, key: Key, recording: boolean): { tracked: string; reset: boolean } {
  const k = `${key.tonic}|${key.scale}`;
  return { tracked: k, reset: k !== tracked && !recording };
}

/**
 * Kette der Live-Führung (zuletzt gespielter Trigger-Akkord): nach jedem Laden eines Projekts und beim Umstellen der
 * Darstellung zurücksetzen – sonst führte der erste Live-Akkord von einem Akkord des vorigen Projekts bzw. der alten
 * Darstellung aus. Nicht beim ersten Lauf.
 */
export function liveChainStep(tracked: string | null, loads: number, legacy: boolean): { tracked: string; reset: boolean } {
  const k = `${loads}|${legacy}`;
  return { tracked: k, reset: tracked !== null && k !== tracked };
}
