// Timeline – reine Hilfen: Fähnchen der Wechsel-Zeile, Abzeichen am Akkord, Funktionsstreifen, Melodiespur ohne
// Melodie, Zustand des Fähnchen-Fensters.
import { metersEqual, normalizeMeter, type Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import type { KeyChangeMode } from "../store/project.svelte";
import { keysEqual, normalizeKey, type HarmonicFunction, type Key } from "../theory";

/** Fähnchen eines Akkords in der Wechsel-Zeile: Tonart und/oder Taktart, Platz bis zum nächsten Fähnchen. */
export interface FlagEntry {
  index: number;
  id: string;
  /** Beginn des Wechselakkords (Beats). */
  at: number;
  key?: Key;
  meter?: Meter;
  /** Platz bis zum nächsten Akkord mit Fähnchen (Beats); hinter dem letzten unbegrenzt. */
  room: number;
}

/**
 * Fähnchen der Wechsel-Zeile: je Akkord mit Tonart- bzw. Taktartwechsel ein Eintrag am Akkordanfang; fallen beide an
 * einem Akkord zusammen, stehen sie im selben Eintrag (nebeneinander). `room` begrenzt die Breite, damit sich Fähnchen
 * dicht aufeinanderfolgender Wechsel nicht überdecken (Text dann gekürzt, voll im Tooltip).
 */
export function flagEntries(items: readonly TimelineItem[], starts: readonly number[]): FlagEntry[] {
  const out: FlagEntry[] = [];
  items.forEach((item, index) => {
    if (!item.key && !item.meter) return;
    out.push({ index, id: item.id, at: starts[index], ...(item.key ? { key: item.key } : {}), ...(item.meter ? { meter: item.meter } : {}), room: Infinity });
  });
  for (let i = 0; i + 1 < out.length; i++) out[i].room = out[i + 1].at - out[i].at;
  return out;
}

/** Abzeichen am Akkord: Kreis „!“ bzw. Symbol (px), Abstand dazwischen, Innenabstand des Blocks je Seite. */
export const BADGE_PX = 15;
export const BADGE_GAP = 3;
export const BLOCK_PAD = 8;
/** Daneben bleibt mindestens so viel Platz für den Anfang von „Stufe · Funktion“. */
export const MIN_TEXT_PX = 16;
/** Längenzahl im Akkord erst ab dieser Breite (zusätzlich zu den Abzeichen). */
export const LEN_MIN_PX = 54;

/** Breite einer Reihe von count Abzeichen (px). */
export function badgesWidth(count: number): number {
  return count > 0 ? count * BADGE_PX + (count - 1) * BADGE_GAP : 0;
}

export type BadgeMode = "none" | "inline" | "dot";

/**
 * Darstellung der Abzeichen (Bass-Vorschlag, Reibung, festgenagelt) eines Akkords der Breite blockPx: unten rechts,
 * wenn sie samt Anfang der Stufen-Zeile hineinpassen, sonst nur ein Punkt oben rechts (Abzeichen beim Darüberfahren und
 * im Inspektor). Das Symbol steht in einer eigenen Zeile darüber und wird so nie überdeckt.
 */
export function badgeMode(blockPx: number, count: number): BadgeMode {
  if (count <= 0) return "none";
  return blockPx - 2 * BLOCK_PAD >= badgesWidth(count) + BADGE_GAP + MIN_TEXT_PX ? "inline" : "dot";
}

/** Längenzahl unten rechts zeigen? Nur, wenn neben den Abzeichen genug Platz bleibt. */
export function showLength(blockPx: number, inlineBadges: number): boolean {
  return blockPx >= LEN_MIN_PX + (inlineBadges > 0 ? badgesWidth(inlineBadges) + BADGE_GAP : 0);
}

/** Farbe des Funktionsstreifens oben am Akkord (Bedeutungsfarben `--fn-t/s/d/none`). */
export function fnTone(func: HarmonicFunction | null | undefined): "t" | "s" | "d" | "none" {
  return func === "T" ? "t" : func === "S" ? "s" : func === "D" ? "d" : "none";
}

/**
 * Melodiespur ohne Melodie: schrumpft auf eine Zeile mit „+ Melodie“ – außer während der Melodie-Eingabe (Aufnahme samt
 * Vorzähler bzw. Schritt-Eingabe), dann braucht sie ihre Höhe für Marke und gespielte Töne.
 */
export function laneCollapsed(notes: number, live: number, melodyMode: boolean): boolean {
  return notes === 0 && live === 0 && !melodyMode;
}

/** Reiter des Fähnchen-Fensters. */
export type FlagTab = "key" | "meter";

/**
 * Zustand des Fähnchen-Fensters am Akkord itemId: Eingaben vorbelegt mit der dort geltenden Tonart bzw. Taktart (Kopie
 * in Normalform – nie der Proxy aus der Oberfläche), Wirkung „neu deuten“.
 */
export interface FlagWindowState {
  kind: "flag";
  itemId: string;
  tab: FlagTab;
  tonic: string;
  scale: string;
  mode: KeyChangeMode;
  meter: Meter;
}

export function flagWindowFor(itemId: string, key: Key, meter: Meter, tab: FlagTab): FlagWindowState {
  return { kind: "flag", itemId, tab, tonic: key.tonic, scale: key.scale, mode: "reinterpret", meter: normalizeMeter(meter) };
}

/** Was „Übernehmen“ im Fähnchen-Fenster setzt (`project.setChangesAt`). */
export interface FlagChanges {
  key?: { key: Key; mode: KeyChangeMode };
  meter?: Meter;
}

/**
 * Übernehmen im Fähnchen-Fenster: der gewählte Reiter immer (Taktart unverändert = „Taktanfang hier“), der andere nur,
 * wenn seine Wahl von der geltenden Tonart bzw. Taktart am Akkord abweicht – geänderte Tonart und Taktart kommen so
 * zusammen in einem Verlaufsschritt, ein unveränderter Reiter bleibt unberührt.
 */
export function flagChanges(state: FlagWindowState, currentKey: Key, currentMeter: Meter): FlagChanges {
  const key: Key = { tonic: state.tonic, scale: state.scale };
  const keyChanged = !keysEqual(normalizeKey(key), normalizeKey(currentKey));
  const meterChanged = !metersEqual(normalizeMeter(state.meter), normalizeMeter(currentMeter));
  const out: FlagChanges = {};
  if (state.tab === "key" || keyChanged) out.key = { key, mode: state.mode };
  if (state.tab === "meter" || meterChanged) out.meter = normalizeMeter(state.meter);
  return out;
}

