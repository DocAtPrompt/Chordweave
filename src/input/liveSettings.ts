import { emptyControllerMap, migrateLearned, parseControllerMap, type ControllerMap } from "./controller";
import type { ValidationError } from "../validation";
import type { LearnedControl } from "./learn";

// Gespeicherte Live-Einstellungen: Unter `chord-progressions:controller` liegen die Belegung (ControllerMap) und
// daneben Pattern-Schalter und Clock-Einstellung. Export/Import betrifft nur die Belegung.

export type ClockMode = "off" | "follow";

export interface LiveSettings {
  /** Pattern-Schalter: gehaltene Akkord-Trigger spielen das Standard-Pattern. */
  pattern: boolean;
  clock: {
    mode: ClockMode;
    /** Portname der Clock-Quelle; "" = alle Eingänge (bis Version 1: Port-ID). */
    source: string;
  };
}

export const DEFAULT_LIVE_SETTINGS: LiveSettings = { pattern: false, clock: { mode: "off", source: "" } };

export interface LoadedController {
  map: ControllerMap;
  live: LiveSettings;
  /**
   * Der alte Übernehmen-Schalter wurde übernommen: Belegung speichern und `learned` aus den Eingabe-Einstellungen
   * entfernen.
   */
  migrated: boolean;
  /** Gespeicherte Belegung unlesbar (Standard-Belegung gilt); unlesbares JSON: Pfad "", Code invalidJson. */
  error: ValidationError | null;
  /**
   * Version 1 bzw. der alte Übernehmen-Schalter speicherten Port-IDs, ohne `portName` vorläufig als "" (beliebiger
   * Eingang) gelesen: nach dem Verbinden mit den Namen der Eingänge erneut laden.
   */
  needsPorts: boolean;
}

function parseLive(v: unknown, port: (p: string) => string): LiveSettings {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const c = o.clock && typeof o.clock === "object" && !Array.isArray(o.clock) ? (o.clock as Record<string, unknown>) : {};
  const d = DEFAULT_LIVE_SETTINGS;
  return {
    pattern: typeof o.pattern === "boolean" ? o.pattern : d.pattern,
    clock: {
      mode: c.mode === "follow" || c.mode === "off" ? c.mode : d.clock.mode,
      source: typeof c.source === "string" && c.source.length <= 500 ? port(c.source) : d.clock.source,
    },
  };
}

/**
 * Liest den Speicher tolerant (fehlend/ungültig → leere Belegung, Standard-Einstellungen) und übernimmt einmalig den
 * Übernehmen-Schalter früherer Versionen (`legacy`) als Aktion „Übernehmen“. Port-IDs (Version 1, alter Schalter)
 * werden über `portName` (Namen der bekannten Eingänge) in Namen übersetzt; unbekannt bzw. ohne Funktion → "".
 */
export function loadController(
  json: string | null,
  legacy: LearnedControl | null,
  portName?: (id: string) => string | undefined,
): LoadedController {
  let raw: unknown = null;
  try {
    raw = json ? JSON.parse(json) : null;
  } catch {
    raw = undefined;
  }
  const v1 = !!raw && typeof raw === "object" && (raw as Record<string, unknown>).version === 1;
  const port = (p: string) => (v1 ? (p && portName?.(p)) || "" : p);
  const invalidJson: ValidationError = { path: "", issue: { code: "invalidJson" } };
  const parsed = raw ? parseControllerMap(raw, { portName }) : { map: null, error: raw === undefined ? invalidJson : null };
  const base = parsed.map ?? emptyControllerMap();
  const map = migrateLearned(base, legacy && { ...legacy, port: (legacy.port && portName?.(legacy.port)) || "" });
  return {
    map,
    live: parseLive(raw, port),
    migrated: legacy !== null,
    error: parsed.error,
    needsPorts: !portName && ((v1 && parsed.map !== null) || legacy !== null),
  };
}

/** Unter diesem Schlüssel wird eine unlesbare Belegung gesichert, bevor die leere sie überschreibt. */
export const CONTROLLER_BACKUP_KEY = "chord-progressions:controller-backup";

/** Zu sichernder Speicherinhalt: der gelesene Text, wenn er unlesbar war (sonst null). */
export function brokenBackup(json: string | null, loaded: LoadedController): string | null {
  return json && loaded.error ? json : null;
}

/** Speicherinhalt: Belegung plus Live-Einstellungen. */
export function serializeController(map: ControllerMap, live: LiveSettings): string {
  return JSON.stringify({ ...map, pattern: live.pattern, clock: { ...live.clock } });
}
