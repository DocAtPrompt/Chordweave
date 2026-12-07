/**
 * Reine Hilfen der Kopfleiste und Transportzeile: Zustand des MIDI-Knopfs, Aufnahme-Knopf mit Umschalter Akkorde |
 * Melodie, Raster je Aufnahme-Art.
 */
import { MELODY_GRIDS, type MelodyGridChoice } from "../input/melodyRecorder";
import type { GridChoice } from "../input/recorder";
import type { RecordKind } from "./uiSettings";

export interface MidiIndicatorInput {
  status: "idle" | "ready" | "unsupported" | "denied";
  /** Gewählter Ausgang; "" = MIDI aus. */
  portId: string;
  muted: boolean;
  thru: boolean;
  /** Gewählter Eingang hört den gewählten Ausgang (Rückkopplung, Thru bleibt aus). */
  echoInput: boolean;
  clockMode: "off" | "follow";
  clockRunning: boolean;
  clockLost: boolean;
}

export type MidiWarning = "thruEcho" | "thruNoOutput" | "denied" | "clockLost";

export interface MidiIndicator {
  /** idle = nicht verbunden; unavailable = kein bzw. verweigertes MIDI; ready = verbunden ohne Ausgang; output = sendet. */
  state: "idle" | "unavailable" | "ready" | "output";
  /** „MIDI stumm“ bei gewähltem Ausgang (durchgestrichen). */
  muted: boolean;
  /** Punkt am Knopf: die wichtigste Warnung (Freigabe verweigert, Thru-Echo, Thru ohne Ausgang, Clock verloren). */
  warn: MidiWarning | null;
  clock: "off" | "waiting" | "running";
}

/** Zustand des MIDI-Knopfs: verbunden, stumm, Warnung, Clock aktiv. */
export function midiIndicator(s: MidiIndicatorInput): MidiIndicator {
  const ready = s.status === "ready";
  const state = s.status === "idle" ? "idle" : !ready ? "unavailable" : s.portId ? "output" : "ready";
  let warn: MidiWarning | null = null;
  if (s.status === "denied") warn = "denied";
  else if (ready && s.thru && s.echoInput) warn = "thruEcho";
  else if (ready && s.thru && !s.portId) warn = "thruNoOutput";
  else if (s.clockMode === "follow" && s.clockLost && !s.clockRunning) warn = "clockLost";
  const clock = s.clockMode !== "follow" ? "off" : s.clockRunning ? "running" : "waiting";
  return { state, muted: state === "output" && s.muted, warn, clock };
}

/** ● Aufnahme: ohne laufende Aufnahme startet die gewählte Art, sonst beendet der Knopf die laufende (jede Art). */
export function recordAction(kind: RecordKind, recording: boolean): "stop" | RecordKind {
  return recording ? "stop" : kind;
}

const CHORD_GRIDS: readonly GridChoice[] = ["eighth", "beat", "half", "bar"];

/** Raster der Aufnahme-Einstellungen je Art: Akkorde Achtel … Takt, Melodie 16tel/Achtel/Zählzeit. */
export function recordGrids(kind: "chords"): readonly GridChoice[];
export function recordGrids(kind: "melody"): readonly MelodyGridChoice[];
export function recordGrids(kind: RecordKind): readonly (GridChoice | MelodyGridChoice)[];
export function recordGrids(kind: RecordKind): readonly (GridChoice | MelodyGridChoice)[] {
  return kind === "chords" ? CHORD_GRIDS : MELODY_GRIDS;
}
