import { DEFAULT_METER, METERS, groupingsFor, groupsOf, normalizeMeter, pulses, type Meter } from "../meter";

export type PlayMode = "block" | "arpUp" | "arpDown" | "arpUpDown" | "strum";

export interface Step {
  on: boolean;
  velocity: number;
}

export interface VoiceGrid {
  bass: boolean[];
  /** [0] = tiefste Stimme. */
  voices: boolean[][];
}

export interface Pattern {
  id: string;
  name: string;
  bars: 1 | 2 | 4;
  /** Taktart des Patterns (fehlt in alten Daten → 4/4): bestimmt die Schritte je Takt. */
  meter: Meter;
  steps: Step[];
  mode: PlayMode;
  voiceGrid: VoiceGrid | null;
  /** Beginnt ein Akkord ohne Anschlag auf seinem ersten Schritt, wird er dort trotzdem angeschlagen. */
  anchor: boolean;
  swing: number;
  humanize: { timingMs: number; velocityPct: number };
}

/** Wählbare Pattern-Taktarten (Pattern-Editor): alle Taktarten, 5/8 und 7/8 je Gruppierung. */
export const PATTERN_METERS: readonly Meter[] = METERS.flatMap((m) =>
  groupingsFor(m).length > 1 ? groupingsFor(m).map((groups) => normalizeMeter({ ...m, groups })) : [m],
);

/** Eindeutiger Schlüssel einer Taktart inkl. wirksamer Gruppierung (Auswahllisten): „7/8:3+2+2“. */
export function meterKey(m: Meter): string {
  const groups = groupingsFor(m).length > 1 ? ":" + groupsOf(m)!.join("+") : "";
  return m.num + "/" + m.den + groups;
}

/** Schritte (16tel) je Takt der Taktart: num × 16 / den (4/4 = 16, 3/4 = 12, 6/8 = 12, 7/8 = 14). */
export function stepsPerBar(meter: Meter): number {
  return (meter.num * 16) / meter.den;
}
export const MAX_VOICES = 6;
export const DEFAULT_STEP_VELOCITY = 0.8;
export const BAR_OPTIONS: Pattern["bars"][] = [1, 2, 4];
export const PLAY_MODES: PlayMode[] = ["block", "arpUp", "arpDown", "arpUpDown", "strum"];
export const MAX_SWING = 0.6;
export const MAX_HUMANIZE_MS = 30;
export const MAX_HUMANIZE_PCT = 30;

let counter = 0;
export function newPatternId(): string {
  counter += 1;
  return `p${Date.now().toString(36)}${counter}`;
}

export function stepCount(p: Pick<Pattern, "bars" | "meter">): number {
  return p.bars * stepsPerBar(p.meter);
}

/**
 * Markierung je Schritt eines Takts (Pattern-Editor): „bar“ am Taktanfang, „pulse“ auf den übrigen Zählzeiten
 * (x/4 jede Viertel, x/8 die Gruppenanfänge), sonst "".
 */
export function stepMarks(meter: Meter): ("bar" | "pulse" | "")[] {
  const marks: ("bar" | "pulse" | "")[] = Array(stepsPerBar(meter)).fill("");
  for (const p of pulses(meter)) marks[Math.round(p * 4)] = p === 0 ? "bar" : "pulse";
  return marks;
}

export function makeSteps(count: number, on: number[] = [], velocities: Record<number, number> = {}): Step[] {
  const set = new Set(on);
  return Array.from({ length: count }, (_, i) => ({
    on: set.has(i),
    velocity: velocities[i] ?? DEFAULT_STEP_VELOCITY,
  }));
}

export function makePattern(name: string, init: Partial<Omit<Pattern, "id" | "name">> = {}): Pattern {
  const bars = init.bars ?? 1;
  const meter = init.meter ? normalizeMeter(init.meter) : { ...DEFAULT_METER };
  return {
    id: newPatternId(),
    name,
    bars,
    meter,
    steps: init.steps ?? makeSteps(bars * stepsPerBar(meter)),
    mode: init.mode ?? "block",
    voiceGrid: init.voiceGrid ?? null,
    anchor: init.anchor ?? true,
    swing: init.swing ?? 0,
    humanize: init.humanize ?? { timingMs: 0, velocityPct: 0 },
  };
}

export const MAX_PATTERN_NAME = 80;

/**
 * Name einer Kopie: vorhandene Endungen („ (C)“, „ Kopie“, „ Copy“) ersetzen statt stapeln, auf Höchstlänge kürzen.
 * Die Wort-Endungen sind `common.copySuffix` beider Sprachen (das Suffix selbst übergibt der Aufrufer).
 */
export function copyName(name: string, suffix: string, max = MAX_PATTERN_NAME): string {
  const base = name.replace(/(?:\s+\([^()]*\)|\s+(?:Kopie|Copy))+$/u, "").trim() || name.trim();
  const tail = ` ${suffix}`;
  return base.slice(0, Math.max(0, max - tail.length)).trimEnd() + tail;
}

export function clonePattern(p: Pattern, name = p.name): Pattern {
  return {
    ...structuredClone(p),
    id: newPatternId(),
    name,
  };
}

function resizeRow<T>(row: T[], count: number): T[] {
  return Array.from({ length: count }, (_, i) => structuredClone(row[i % row.length]));
}

/** Ändert die Länge: Vergrößern wiederholt den Inhalt, Verkleinern schneidet ab. */
export function resizePattern(p: Pattern, bars: Pattern["bars"]): Pattern {
  const count = bars * stepsPerBar(p.meter);
  const cut = <T,>(row: T[]) => (count >= row.length ? resizeRow(row, count) : row.slice(0, count));
  return {
    ...p,
    bars,
    steps: cut(p.steps),
    voiceGrid: p.voiceGrid && { bass: cut(p.voiceGrid.bass), voices: p.voiceGrid.voices.map(cut) },
  };
}

/** true, wenn beim Verkürzen auf bars gesetzte Schritte verloren gingen. */
export function losesStepsOnShrink(p: Pattern, bars: Pattern["bars"]): boolean {
  const count = bars * stepsPerBar(p.meter);
  const lost = (row: boolean[]) => row.slice(count).some(Boolean);
  return (
    lost(p.steps.map((s) => s.on)) ||
    (!!p.voiceGrid && (lost(p.voiceGrid.bass) || p.voiceGrid.voices.some(lost)))
  );
}

/** Zeile je Takt umbauen: jeder Takt auf `to` Schritte gekürzt bzw. mit `fill` aufgefüllt. */
function rebar<T>(row: T[], bars: number, from: number, to: number, fill: () => T): T[] {
  return Array.from({ length: bars * to }, (_, i) => {
    const bar = Math.floor(i / to);
    const k = i % to;
    return k < from && row[bar * from + k] !== undefined ? structuredClone(row[bar * from + k]) : fill();
  });
}

/**
 * Ändert die Taktart des Patterns: jeder Takt wird auf die neue Schrittzahl gekürzt bzw. leer
 * aufgefüllt (Rhythmuszeile und Stimmenraster); die Takte bleiben.
 */
export function setPatternMeter(p: Pattern, meter: Meter): Pattern {
  const m = normalizeMeter(meter);
  const from = stepsPerBar(p.meter);
  const to = stepsPerBar(m);
  const row = <T,>(r: T[], fill: () => T) => rebar(r, p.bars, from, to, fill);
  return {
    ...p,
    meter: m,
    steps: row(p.steps, () => ({ on: false, velocity: DEFAULT_STEP_VELOCITY })),
    voiceGrid: p.voiceGrid && {
      bass: row(p.voiceGrid.bass, () => false),
      voices: p.voiceGrid.voices.map((r) => row(r, () => false)),
    },
  };
}

/** true, wenn beim Wechsel auf meter gesetzte Schritte verloren gingen (Takte werden kürzer). */
export function losesStepsOnMeterChange(p: Pattern, meter: Meter): boolean {
  const from = stepsPerBar(p.meter);
  const to = stepsPerBar(meter);
  if (to >= from) return false;
  const lost = (r: boolean[]) => r.some((on, i) => on && i % from >= to);
  return lost(p.steps.map((s) => s.on)) || (!!p.voiceGrid && (lost(p.voiceGrid.bass) || p.voiceGrid.voices.some(lost)));
}

function arpVoice(mode: PlayMode, k: number, voiceCount: number): number {
  if (mode === "arpUp") return k % voiceCount;
  if (mode === "arpDown") return voiceCount - 1 - (k % voiceCount);
  const cycle = Math.max(1, 2 * voiceCount - 2);
  const pos = k % cycle;
  return pos < voiceCount ? pos : cycle - pos;
}

/** Erzeugt das Stimmenraster aus Rhythmuszeile und Spielart (Arpeggien auf voiceCount Stimmen verteilt). */
export function expandVoiceGrid(p: Pattern, voiceCount = 4): Pattern {
  voiceCount = Math.min(MAX_VOICES, Math.max(1, Math.round(voiceCount) || 1));
  const n = p.steps.length;
  const voices = Array.from({ length: MAX_VOICES }, () => Array<boolean>(n).fill(false));
  const arp = p.mode === "arpUp" || p.mode === "arpDown" || p.mode === "arpUpDown";
  let k = 0;
  p.steps.forEach((s, i) => {
    if (!s.on) return;
    if (arp) voices[arpVoice(p.mode, k++, voiceCount)][i] = true;
    else for (let v = 0; v < voiceCount; v++) voices[v][i] = true;
  });
  return { ...p, voiceGrid: { bass: Array<boolean>(n).fill(false), voices } };
}

export function collapseVoiceGrid(p: Pattern): Pattern {
  return { ...p, voiceGrid: null };
}

export function toggleStep(p: Pattern, i: number, on = !p.steps[i].on): Pattern {
  return { ...p, steps: p.steps.map((s, idx) => (idx === i ? { ...s, on } : s)) };
}

export function setStepVelocity(p: Pattern, i: number, velocity: number): Pattern {
  const v = Math.min(1, Math.max(0.05, velocity));
  return { ...p, steps: p.steps.map((s, idx) => (idx === i ? { ...s, velocity: v } : s)) };
}

export type GridRow = "bass" | number;

export function toggleGridCell(p: Pattern, row: GridRow, i: number, on?: boolean): Pattern {
  if (!p.voiceGrid) return p;
  const flip = (r: boolean[]) => r.map((x, idx) => (idx === i ? (on ?? !x) : x));
  const g = p.voiceGrid;
  return {
    ...p,
    voiceGrid: row === "bass"
      ? { ...g, bass: flip(g.bass) }
      : { ...g, voices: g.voices.map((r, v) => (v === row ? flip(r) : r)) },
  };
}

export function gridCell(p: Pattern, row: GridRow, i: number): boolean {
  if (!p.voiceGrid) return false;
  return row === "bass" ? p.voiceGrid.bass[i] : p.voiceGrid.voices[row][i];
}
