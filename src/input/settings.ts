import { parseLearned, type LearnedControl } from "./learn";
import type { GridChoice } from "./recorder";

/** Einstellungen der Eingabe (localStorage, nicht im Projekt). */
export interface InputSettings {
  /** Gewählter Eingang; "" = alle. */
  portId: string;
  thru: boolean;
  grid: GridChoice;
  /** Leiste per × ausgeblendet. */
  hidden: boolean;
  /** Mithören: gespielte Töne der Melodie-Eingabe im Browser-Melodieklang (fehlt in älteren Daten → an). */
  monitor: boolean;
}

export const INPUT_SETTINGS_KEY = "chord-progressions:input";

export const DEFAULT_INPUT_SETTINGS: InputSettings = { portId: "", thru: false, grid: "beat", hidden: false, monitor: true };

/** Rasterwahl; ältere Einstellungen speicherten Schläge (1, 2, 4). */
function parseGrid(v: unknown): GridChoice | null {
  if (v === "eighth" || v === "beat" || v === "half" || v === "bar") return v;
  return v === 1 ? "beat" : v === 2 ? "half" : v === 4 ? "bar" : null;
}

function parseObject(json: string | null): Record<string, unknown> {
  try {
    const v: unknown = json ? JSON.parse(json) : null;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // Standard
  }
  return {};
}

/** Liest gespeicherte Einstellungen tolerant: Ungültiges fällt auf den Standard zurück. */
export function parseInputSettings(json: string | null): InputSettings {
  const o = parseObject(json);
  const d = DEFAULT_INPUT_SETTINGS;
  return {
    portId: typeof o.portId === "string" ? o.portId : d.portId,
    thru: typeof o.thru === "boolean" ? o.thru : d.thru,
    grid: parseGrid(o.grid) ?? d.grid,
    hidden: typeof o.hidden === "boolean" ? o.hidden : d.hidden,
    monitor: typeof o.monitor === "boolean" ? o.monitor : d.monitor,
  };
}

/**
 * Übernehmen-Schalter früherer Versionen (`learned` in den gespeicherten Einstellungen) für die einmalige Migration in
 * die Controller-Belegung; null ohne bzw. bei ungültigem Eintrag.
 */
export function legacyLearned(json: string | null): LearnedControl | null {
  return parseLearned(parseObject(json).learned);
}
