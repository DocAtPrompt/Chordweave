// Melodiespur der Timeline, rein: Tonhöhen-Bereich, Lage der Balken, Tasten zum Bearbeiten.
import { MAX_NOTE_BEATS, MELODY_GRID, MIN_NOTE_BEATS, type AbsNote, type NoteChange } from "../store/melody";

/** Höhe der Spur in px (Band zwischen Lineal und Akkorden, ≈ 64 px). */
export const LANE_HEIGHT = 64;

/** Tonhöhen-Bereich der Spur (inklusive). */
export interface PitchRange {
  low: number;
  high: number;
}

/** Ohne Melodie: C4–C5 (Lage einer üblichen Melodie). */
export const DEFAULT_RANGE: PitchRange = { low: 60, high: 72 };
/** Rand über und unter der Melodie (Halbtöne). */
const MARGIN = 2;
/** Mindestumfang (Halbtöne): eine Oktave, sonst würden einzelne Noten riesig. */
const MIN_SPAN = 12;

/**
 * Bereich passt sich an die Melodie an: tiefster bis höchster Ton mit Rand, mindestens eine Oktave (um die Mitte
 * erweitert), in 0–127; ohne Noten die Standardlage.
 */
export function pitchRange(notes: readonly { pitch: number }[]): PitchRange {
  if (!notes.length) return { ...DEFAULT_RANGE };
  let low = Math.min(...notes.map((n) => n.pitch)) - MARGIN;
  let high = Math.max(...notes.map((n) => n.pitch)) + MARGIN;
  if (high - low < MIN_SPAN) {
    const extra = MIN_SPAN - (high - low);
    low -= Math.floor(extra / 2);
    high += Math.ceil(extra / 2);
  }
  if (low < 0) [low, high] = [0, high - low];
  if (high > 127) [low, high] = [Math.max(0, low - (high - 127)), 127];
  return { low, high };
}

/** Höhe einer Notenzeile (px) im Bereich. */
export function rowHeight(range: PitchRange, height = LANE_HEIGHT): number {
  return height / (range.high - range.low + 1);
}

/** Oberkante des Balkens einer Tonhöhe (px; hohe Töne oben). */
export function yOfPitch(pitch: number, range: PitchRange, height = LANE_HEIGHT): number {
  return (range.high - pitch) * rowHeight(range, height);
}

/** Tonhöhe an der Höhe y (px ab Oberkante), auf den Bereich begrenzt. */
export function pitchAtY(y: number, range: PitchRange, height = LANE_HEIGHT): number {
  const p = range.high - Math.floor(y / rowHeight(range, height));
  return Math.max(range.low, Math.min(range.high, p));
}

/** Beginn (Beats) an der Stelle x aufs Melodie-Raster (abgerundet, ≥ 0). */
export function beatOnGrid(beat: number): number {
  return Math.max(0, Math.floor(beat / MELODY_GRID + 1e-9) * MELODY_GRID);
}

/** Bearbeiten einer ausgewählten Note per Tastatur: Änderung der Note (Store) bzw. Löschen, Auswahl aufheben. */
export type NoteEdit = Exclude<NoteChange, { kind: "setLength" }> | { kind: "delete" } | { kind: "deselect" };

export interface KeyInput {
  key: string;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  ctrl: boolean;
}

/**
 * Taste → Bearbeitung der ausgewählten Note: ↑/↓ Halbton, ⇧↑/⇧↓ Oktave, ←/→ Länge um einen Rasterschritt, ⌥←/⌥→ Lage
 * um einen Rasterschritt, Entf/Backspace löschen, Escape hebt die Auswahl auf. Mit ⌘/Strg nichts (App-Kürzel).
 */
export function noteEditFor(k: KeyInput): NoteEdit | null {
  if (k.meta || k.ctrl) return null;
  switch (k.key) {
    case "ArrowUp":
      return k.alt ? null : { kind: "pitch", semis: k.shift ? 12 : 1 };
    case "ArrowDown":
      return k.alt ? null : { kind: "pitch", semis: k.shift ? -12 : -1 };
    case "ArrowLeft":
      return k.shift ? null : k.alt ? { kind: "move", steps: -1 } : { kind: "length", steps: -1 };
    case "ArrowRight":
      return k.shift ? null : k.alt ? { kind: "move", steps: 1 } : { kind: "length", steps: 1 };
    case "Delete":
    case "Backspace":
      return k.shift || k.alt ? null : { kind: "delete" };
    case "Escape":
      return { kind: "deselect" };
    default:
      return null;
  }
}

/** Note, die bei start beginnt (Auswahl über den Beginn); null ohne. */
export function noteAt(notes: readonly AbsNote[], start: number | null): AbsNote | null {
  if (start === null) return null;
  return notes.find((n) => Math.abs(n.start - start) < 1e-9) ?? null;
}

/**
 * Länge beim Ziehen am Ende: aufs Raster, ¼ … 64, höchstens bis max (Beginn der nächsten Note bzw. Ende der Folge, wie
 * `changedNote` im Store; klingt die Note schon darüber hinaus, höchstens bis zu ihrer Länge).
 */
export function dragLength(beats: number, max = MAX_NOTE_BEATS): number {
  const b = Math.round(beats / MELODY_GRID) * MELODY_GRID;
  return Math.min(MAX_NOTE_BEATS, Math.max(MIN_NOTE_BEATS, Math.min(b, Math.max(MIN_NOTE_BEATS, max))));
}

/** Größte Länge beim Ziehen der klingenden Note index: bis zur nächsten Note bzw. zum Ende der Folge (mindestens ihre jetzige). */
export function dragLimit(notes: readonly AbsNote[], index: number, seqEnd: number): number {
  const n = notes[index];
  if (!n) return MAX_NOTE_BEATS;
  const next = notes[index + 1];
  return Math.max(n.beats, Math.min(next ? next.start : Infinity, seqEnd) - n.start);
}

/**
 * Elemente mit eigener Pfeil-Bedienung: Reiterleiste, Menüs, Auswahllisten, Zirkel-Felder, Regler, Trenner der
 * Werkbank, Eingabefelder. Liegt der Fokus darin, wirken die Pfeiltasten nicht auf die Melodie; ein Fokus dorthin hebt
 * die Notenauswahl auf.
 */
export const ARROW_OWNERS =
  '[role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], [role="radiogroup"], [role="slider"], [role="separator"], [role="tree"], [role="grid"], [data-ring], input, select, textarea, [contenteditable]';

/** Liegt el in einem Element mit eigener Pfeil-Bedienung? (el ohne DOM-Abhängigkeit: nur `closest`.) */
export function ownsArrows(el: { closest(selector: string): unknown } | null | undefined): boolean {
  return !!el && typeof el.closest === "function" && !!el.closest(ARROW_OWNERS);
}

/** Kennzeichen einer Note für die Markierung (Reibung); null = keine. */
export type NoteMark = "friction" | null;
