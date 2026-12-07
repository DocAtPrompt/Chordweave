import type { Meter } from "../meter";
import { MAX_VOICES, clonePattern, makeSteps, stepsPerBar, type Pattern, type PlayMode } from "./model";

/** Vorlage ohne Namen – der Anzeigename kommt aus i18n (`presets.<id>`). */
interface PresetDef {
  id: string;
  /** Taktart; ohne Angabe 4/4. */
  meter?: Meter;
  bars?: Pattern["bars"];
  on: number[];
  velocities?: Record<number, number>;
  mode?: PlayMode;
  anchor?: boolean;
  /** Stimmenraster: Bass-Schritte und Schritte aller Stimmen. */
  grid?: { bass: number[]; voices: number[] };
}

const even = (n: number) => Array.from({ length: n / 2 }, (_, i) => i * 2);
const all = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Betonung: Velocity je Schritt, alle übrigen gesetzten Schritte `rest`. */
const accents = (on: number[], strong: Record<number, number>, rest: number) =>
  Object.fromEntries(on.map((i) => [i, strong[i] ?? rest]));

const M34: Meter = { num: 3, den: 4 };
const M68: Meter = { num: 6, den: 8 };

const DEFS: PresetDef[] = [
  { id: "hold", on: [] },
  { id: "whole", on: [0] },
  { id: "quarters", on: [0, 4, 8, 12], velocities: { 0: 0.9, 8: 0.85 } },
  { id: "eighths", on: even(16), velocities: { 0: 0.9, 8: 0.85, 2: 0.65, 6: 0.65, 10: 0.65, 14: 0.65 } },
  { id: "charleston", on: [0, 6], velocities: { 0: 0.9, 6: 0.8 } },
  { id: "bossa", bars: 2, on: [0, 3, 6, 10, 12, 18, 22, 24, 27, 30], velocities: { 0: 0.9, 24: 0.85 } },
  { id: "offbeat", on: [2, 6, 10, 14], anchor: false },
  { id: "popStrum", on: [0, 4, 6, 10, 12, 14], mode: "strum", velocities: { 0: 0.95, 4: 0.8, 6: 0.6, 10: 0.6, 12: 0.8, 14: 0.6 } },
  { id: "arpUp16", on: all(16), mode: "arpUp", velocities: { 0: 0.9, 4: 0.85, 8: 0.85, 12: 0.85 } },
  { id: "arpUpDown8", on: even(16), mode: "arpUpDown" },
  { id: "arpDown8", on: even(16), mode: "arpDown" },
  // Taktarten: Betonung auf der Eins und den Gruppenanfängen.
  // Walzer: Bass auf 1, Akkord auf 2 und 3 (ohne Anker, sonst klänge der Akkord auch auf 1).
  { id: "waltz34", meter: M34, on: [0, 4, 8], velocities: { 0: 0.95, 4: 0.65, 8: 0.6 }, anchor: false, grid: { bass: [0], voices: [4, 8] } },
  { id: "arp34", meter: M34, on: even(12), mode: "arpUp", velocities: accents(even(12), { 0: 0.9 }, 0.65) },
  { id: "ballad68", meter: M68, on: even(12), velocities: accents(even(12), { 0: 0.95, 6: 0.8 }, 0.55) },
  { id: "arp68", meter: M68, on: even(12), mode: "arpUpDown", velocities: accents(even(12), { 0: 0.9, 6: 0.8 }, 0.6) },
  { id: "shuffle128", meter: { num: 12, den: 8 }, on: even(24), velocities: accents(even(24), { 0: 0.95, 6: 0.75, 12: 0.85, 18: 0.75 }, 0.5) },
  { id: "groups58", meter: { num: 5, den: 8 }, on: even(10), velocities: accents(even(10), { 0: 0.95, 6: 0.8 }, 0.55) },
  { id: "groups78", meter: { num: 7, den: 8 }, on: even(14), velocities: accents(even(14), { 0: 0.95, 4: 0.8, 8: 0.8 }, 0.55) },
];

export const DEFAULT_PRESET_ID = "hold";

function build(def: PresetDef): Pattern {
  const bars = def.bars ?? 1;
  const meter = def.meter ?? { num: 4, den: 4 };
  const n = bars * stepsPerBar(meter);
  const row = (on: number[]) => Array.from({ length: n }, (_, i) => on.includes(i));
  return {
    id: `preset-${def.id}`,
    name: def.id, // nur intern; Anzeige über i18n, Kopien erhalten den Namen der Sprache (presetCopy)
    bars,
    meter,
    steps: makeSteps(n, def.on, def.velocities),
    mode: def.mode ?? "block",
    voiceGrid: def.grid ? { bass: row(def.grid.bass), voices: Array.from({ length: MAX_VOICES }, () => row(def.grid!.voices)) } : null,
    anchor: def.anchor ?? true,
    swing: 0,
    humanize: { timingMs: 0, velocityPct: 0 },
  };
}

/** IDs der Vorlagen (Schlüssel `presets.<id>`). */
export const PRESET_IDS: readonly string[] = DEFS.map((d) => d.id);

/** Unveränderliche Vorlagen (Name = ID, nur intern); ins Projekt immer über presetCopy() übernehmen. */
export const PRESETS: readonly Pattern[] = DEFS.map(build);

/** Vorlagen-ID eines Patterns aus PRESETS („preset-hold“ → „hold“); null für alle anderen Patterns. */
export function presetIdOf(p: Pattern): string | null {
  return PRESETS.some((x) => x.id === p.id) ? p.id.slice("preset-".length) : null;
}

/** Kopie einer Vorlage mit neuer ID; name = Anzeigename in der Sprache der Oberfläche (ohne: die interne ID). */
export function presetCopy(presetId: string, name?: string): Pattern {
  const p = PRESETS.find((x) => x.id === presetId || x.id === `preset-${presetId}`);
  if (!p) throw new Error(`Unbekanntes Preset: ${presetId}`);
  return clonePattern(p, name ?? p.name);
}
