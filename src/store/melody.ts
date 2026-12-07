// Melodiespur, rein: einstimmige Noten mit Besitz am Timeline-Element. Eine Note gehört zu dem Element, in dem sie
// beginnt; gespeichert ist ihr Abstand zu dessen Anfang. Sie darf über dessen Ende hinausklingen (gehaltener Ton über
// den Akkordwechsel). Importiert nichts aus anderen Modulen (Elemente nur über ihre Form).

/** Melodienote am Element: Abstand zum Anfang des Elements, Länge (Beats = Viertel), Tonhöhe (MIDI), Anschlag (MIDI). */
export interface MelodyNote {
  at: number;
  beats: number;
  pitch: number;
  velocity: number;
}

/** Melodienote mit absoluter Startzeit in der Folge (Beats). */
export interface AbsNote {
  start: number;
  beats: number;
  pitch: number;
  velocity: number;
}

/** Raster der Melodie: 16tel (auch in x/8-Taktarten, wie ein Pattern-Schritt). */
export const MELODY_GRID = 0.25;
/** Mindestlänge einer Note. */
export const MIN_NOTE_BEATS = 0.25;
/** Höchstlänge einer Note (wie die Höchstlänge eines Akkords). */
export const MAX_NOTE_BEATS = 64;
/** Höchstzahl an Melodienoten im Projekt. */
export const MAX_NOTES = 4096;
/** Anschlag ohne Angabe (MIDI). */
export const DEFAULT_NOTE_VELOCITY = 100;
/** Melodieklang neuer Projekte (Synth-Preset „lead“ ohne Ladezeit, gehaltener Ton; ID der Instrumenten-Registry). */
export const DEFAULT_MELODY_SOUND = "lead";
/** Melodie-Lautstärke neuer Projekte (Regler 0–1 wie die Master-Lautstärke, 0,5 = Grundpegel). */
export const DEFAULT_MELODY_VOLUME = 0.5;

/** Form eines Elements, soweit die Melodie es braucht. */
export interface MelodyOwner {
  beats: number;
  melody?: MelodyNote[];
}

const EPS = 1e-9;
const onGrid = (v: number) => Math.round(v / MELODY_GRID) * MELODY_GRID;

/**
 * Tonhöhe in 0–127 (außerhalb oktaviert); null, wenn sie keine Zahl ist. Für Transponieren und Eingaben; die
 * Projektdatei verwirft Tonhöhen außerhalb (`cleanNotes`).
 */
export function foldPitch(pitch: number): number | null {
  if (!Number.isFinite(pitch)) return null;
  let p = Math.round(pitch);
  while (p > 127) p -= 12;
  while (p < 0) p += 12;
  return p;
}

/**
 * Noten gültig und einstimmig machen: Beginn und Länge aufs Raster (Beginn ≥ 0, Länge ¼ … 64), Anschlag 1–127; Noten
 * mit Tonhöhe außerhalb 0–127 bzw. ohne gültige Zahlen entfallen. Gleichzeitig beginnende: die oberste zählt. Eine Note
 * endet spätestens mit dem Beginn der nächsten. Ergebnis nach Beginn sortiert.
 */
export function cleanNotes(notes: readonly AbsNote[]): AbsNote[] {
  const valid: AbsNote[] = [];
  for (const n of notes) {
    if (![n.start, n.beats, n.pitch, n.velocity].every(Number.isFinite)) continue;
    if (!Number.isInteger(n.pitch) || n.pitch < 0 || n.pitch > 127) continue;
    const start = Math.max(0, onGrid(n.start));
    const beats = Math.min(MAX_NOTE_BEATS, Math.max(MIN_NOTE_BEATS, onGrid(n.beats)));
    const velocity = Math.min(127, Math.max(1, Math.round(n.velocity)));
    valid.push({ start, beats, pitch: n.pitch, velocity });
  }
  valid.sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const out: AbsNote[] = [];
  for (const n of valid) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.start - n.start) < EPS) continue;
    if (last && last.start + last.beats > n.start + EPS) out[out.length - 1] = { ...last, beats: n.start - last.start };
    out.push(n);
  }
  return out;
}

/** Absolute Noten der Folge, wie gespeichert (nach Beginn sortiert; ohne Kürzen über Elementgrenzen). */
export function absoluteNotes(items: readonly MelodyOwner[]): AbsNote[] {
  const out: AbsNote[] = [];
  let t = 0;
  for (const item of items) {
    for (const n of item.melody ?? []) out.push({ start: t + n.at, beats: n.beats, pitch: n.pitch, velocity: n.velocity });
    t += item.beats;
  }
  return out;
}

/**
 * Klingende Melodie (Wiedergabe, Export, Anzeige): wie gespeichert, aber eine Note endet spätestens mit dem Beginn der
 * nächsten – auch über Elementgrenzen (nach dem Verschieben kann ein gehaltener Ton des einen Elements in die Noten des
 * nächsten ragen; gespeichert bleibt seine Länge, damit Zurückschieben ihn wiederherstellt).
 */
export function soundingMelody(items: readonly MelodyOwner[]): AbsNote[] {
  const notes = absoluteNotes(items);
  return notes.map((n, i) => {
    const next = notes[i + 1];
    return next && n.start + n.beats > next.start ? { ...n, beats: next.start - n.start } : n;
  });
}

/** Anzahl der Melodienoten der Folge. */
export function noteCount(items: readonly MelodyOwner[]): number {
  return items.reduce((s, i) => s + (i.melody?.length ?? 0), 0);
}

/** Element mit diesen Noten (leere Liste = Feld entfällt); dasselbe Objekt, wenn sich nichts ändert. */
export function withMelody<T extends MelodyOwner>(item: T, notes: readonly MelodyNote[]): T {
  if (sameMelody(item.melody, notes)) return item;
  if (notes.length) return { ...item, melody: notes.map((n) => ({ ...n })) };
  const { melody: _m, ...rest } = item;
  return rest as T;
}

/**
 * Noten den Elementen nach ihrer absoluten Startzeit zuordnen (Besitz): jede Note gehört dem Element, in dem sie
 * beginnt. Vorhandene Noten der Elemente werden ersetzt. Noten ab dem Ende der Folge entfallen (der Aufrufer legt
 * vorher N.C.-Plätze an). Gleiche Startzeiten dürfen nicht vorkommen; im Element endet eine Note spätestens mit dem
 * Beginn der nächsten (über Elementgrenzen bleibt die gespeicherte Länge, s. `soundingMelody`).
 */
export function distributeNotes<T extends MelodyOwner>(items: readonly T[], notes: readonly AbsNote[]): T[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  let k = 0;
  let t = 0;
  return items.map((item) => {
    const end = t + item.beats;
    const own: MelodyNote[] = [];
    while (k < sorted.length && sorted[k].start < t - EPS) k++;
    while (k < sorted.length && sorted[k].start < end - EPS) {
      const n = sorted[k++];
      const at = n.start - t;
      const prev = own[own.length - 1];
      // einstimmig im Element: eine Note endet spätestens mit dem Beginn der nächsten
      if (prev && prev.at + prev.beats > at + EPS) own[own.length - 1] = { ...prev, beats: at - prev.at };
      own.push({ at, beats: n.beats, pitch: n.pitch, velocity: n.velocity });
    }
    t = end;
    return withMelody(item, own);
  });
}

/** Noten eines Elements nach einer Längenänderung: Noten, deren Beginn hinter dem Ende läge, entfallen. */
export function trimMelody(notes: readonly MelodyNote[] | undefined, beats: number): MelodyNote[] {
  return (notes ?? []).filter((n) => n.at < beats - EPS);
}

/** Noten um semis Halbtöne verschoben; außerhalb 0–127 oktaviert. */
export function transposeNotes(notes: readonly MelodyNote[] | undefined, semis: number): MelodyNote[] | undefined {
  if (!notes || !semis) return notes ? [...notes] : notes;
  return notes.map((n) => ({ ...n, pitch: foldPitch(n.pitch + semis) ?? n.pitch }));
}

/**
 * Melodie im Zeitraum [start, end) überschreiben (Aufnahme mit Punch, Schritt-Eingabe, Pause): Noten, die im Zeitraum
 * beginnen, entfallen; eine davor beginnende, die hineinklingt, endet am Zeitraumanfang; die neuen Noten (bereinigt;
 * nur die im Zeitraum beginnenden, am Zeitraumende gekürzt) kommen dazu. Nichts verschiebt sich; Noten außerhalb
 * bleiben, wie sie gespeichert sind. Ergebnis nach Beginn sortiert.
 */
export function overwriteNotes(notes: readonly AbsNote[], start: number, end: number, added: readonly AbsNote[]): AbsNote[] {
  const kept: AbsNote[] = [];
  for (const n of notes) {
    if (n.start >= start - EPS && n.start < end - EPS) continue;
    if (n.start < start - EPS && n.start + n.beats > start + EPS) kept.push({ ...n, beats: start - n.start });
    else kept.push(n);
  }
  const fresh = cleanNotes(added)
    .filter((n) => n.start >= start - EPS && n.start < end - EPS)
    .map((n) => (n.start + n.beats > end + EPS ? { ...n, beats: end - n.start } : n));
  return [...kept, ...fresh].sort((a, b) => a.start - b.start);
}

/**
 * Bearbeiten einer Note: Tonhöhe um Halbtöne, Länge um Rasterschritte bzw. auf eine Länge (Ziehen am Ende), Lage um
 * Rasterschritte.
 */
export type NoteChange =
  | { kind: "pitch"; semis: number }
  | { kind: "length"; steps: number }
  | { kind: "setLength"; beats: number }
  | { kind: "move"; steps: number };

/**
 * Note index der gespeicherten Melodie (absolut, nach Beginn sortiert) nach einer Bearbeitung – **ohne eine andere Note
 * zu verändern**: Tonhöhe ändert nur die Tonhöhe (0–127); Länge geht von der klingenden Länge aus und reicht höchstens
 * bis zum Beginn der nächsten Note bzw. bis zum Ende der Folge `seqEnd` (mindestens ¼; klingt die Note schon darüber
 * hinaus, wächst sie nicht weiter); Lage verschiebt die klingende Gestalt und stoppt an den Nachbarn (Ende der
 * klingenden vorigen Note, Beginn der nächsten) bzw. am Anfang und Ende der Folge. Eine davor beginnende, über die Note
 * gehaltene Note begrenzt nach links (sie klingt bis zur Note) und behält ihre Länge. null, wenn sich nichts ändert
 * (Grenze erreicht).
 */
export function changedNote(notes: readonly AbsNote[], index: number, change: NoteChange, seqEnd: number): AbsNote | null {
  const note = notes[index];
  if (!note) return null;
  const prev = notes[index - 1];
  const next = notes[index + 1];
  const sounding = next ? Math.min(note.beats, next.start - note.start) : note.beats;
  const prevEnd = prev ? Math.min(prev.start + prev.beats, note.start) : 0;
  const limitEnd = Math.min(next ? next.start : Infinity, seqEnd);
  if (change.kind === "pitch") {
    const pitch = note.pitch + change.semis;
    return change.semis && pitch >= 0 && pitch <= 127 ? { ...note, pitch } : null;
  }
  if (change.kind === "move") {
    const start = onGrid(note.start + change.steps * MELODY_GRID);
    const room = Math.max(limitEnd, note.start + sounding);
    const clamped = change.steps < 0 ? Math.max(start, onGrid(prevEnd), 0) : Math.min(start, onGrid(room - sounding));
    if (Math.abs(clamped - note.start) < EPS || clamped >= seqEnd - EPS) return null;
    return { ...note, start: clamped, beats: sounding };
  }
  const target = change.kind === "length" ? sounding + change.steps * MELODY_GRID : change.beats;
  let beats = Math.min(MAX_NOTE_BEATS, Math.max(MIN_NOTE_BEATS, onGrid(target)));
  const maxLen = limitEnd - note.start;
  if (beats > maxLen + EPS) beats = Math.min(beats, Math.max(sounding, maxLen));
  // keine sichtbare Änderung (klingende Länge gleich): kein Schritt
  return Math.abs(beats - sounding) < EPS ? null : { ...note, beats };
}

/** Gleiche Noten (Reihenfolge, Lage, Länge, Tonhöhe, Anschlag); fehlend = leer. */
export function sameMelody(a: readonly MelodyNote[] | undefined, b: readonly MelodyNote[] | undefined): boolean {
  if (a === b) return true;
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((n, i) => n.at === y[i].at && n.beats === y[i].beats && n.pitch === y[i].pitch && n.velocity === y[i].velocity);
}

/**
 * Noten eines Elements in die gültige Form (Projektdatei, Store): bereinigt wie `cleanNotes`, nur Noten, die im
 * Element beginnen (0 ≤ Abstand < Länge).
 */
export function cleanItemMelody(notes: readonly MelodyNote[], beats: number): MelodyNote[] {
  // erst die Noten außerhalb weg (sie kürzen sonst die letzte Note im Element), dann bereinigen
  const inside = notes.filter((n) => Number.isFinite(n.at) && Math.max(0, onGrid(n.at)) < beats - EPS);
  return cleanNotes(inside.map((n) => ({ start: n.at, beats: n.beats, pitch: n.pitch, velocity: n.velocity })))
    .map((n) => ({ at: n.start, beats: n.beats, pitch: n.pitch, velocity: n.velocity }));
}
