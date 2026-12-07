import {
  chroma, effectiveSemis, keysEqual, normalizeKey, transposeChord, transposeKey, voiceChord, voiceLead, type Chord, type Key,
} from "../theory";
import { barBeats, isNormalMeter, metersEqual, normalizeMeter, pulses, type Meter } from "../meter";
import {
  MAX_NOTES, absoluteNotes, changedNote, distributeNotes, overwriteNotes, sameMelody, soundingMelody, transposeNotes, trimMelody, withMelody,
  type AbsNote, type MelodyNote, type NoteChange,
} from "./melody";

export interface TimelineItem {
  id: string;
  /** Akkord; null = „N.C.“ (kein Akkord): klingt stumm, spielt kein Pattern, hat keine Stufe. */
  chord: Chord | null;
  beats: number;
  /**
   * Melodienoten, die in diesem Element beginnen (Abstand zum Anfang des Elements, nach Beginn sortiert, einstimmig);
   * fehlt ohne Noten.
   */
  melody?: MelodyNote[];
  /** Eigenes Pattern; ohne Angabe gilt das Standard-Pattern des Projekts. */
  patternId?: string;
  /** Tonartwechsel: ab diesem Akkord gilt diese Tonart (bis zum nächsten Akkord mit eigenem `key`). */
  key?: Key;
  /** Taktartwechsel: ab diesem Akkord gilt diese Taktart, und mit ihm beginnt ein neuer Takt. */
  meter?: Meter;
}

/** Höchstlänge eines Akkords in Schlägen (auch Grenze der Projektdatei). */
export const MAX_BEATS = 64;

/** Kleinster Längenschritt in Schlägen (Viertel): eine Achtel. */
export const MIN_BEATS = 0.5;

/** Länge eines Akkords: Vielfache von ½ Schlag von ½ bis MAX_BEATS (NaN → 1, ±∞ → Grenze bzw. 1). */
export function clampBeats(beats: number): number {
  if (!Number.isFinite(beats)) return Number.isNaN(beats) ? 1 : beats > 0 ? MAX_BEATS : 1;
  return Math.min(MAX_BEATS, Math.max(MIN_BEATS, Math.round(beats / MIN_BEATS) * MIN_BEATS));
}

let counter = 0;
export function newId(): string {
  counter += 1;
  return `i${Date.now().toString(36)}${counter}`;
}

export function insertItem(items: TimelineItem[], index: number, chord: Chord | null, beats: number): TimelineItem[] {
  const at = Math.max(0, Math.min(index, items.length));
  const item: TimelineItem = { id: newId(), chord, beats: clampBeats(beats) };
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** Fügt mehrere Akkorde (bzw. N.C.) ab index ein (Längen paarweise, per clampBeats geklemmt), ohne Melodie. */
export function insertItems(items: TimelineItem[], index: number, chords: (Chord | null)[], beats: number[]): TimelineItem[] {
  const at = Math.max(0, Math.min(index, items.length));
  const added = chords.map((chord, i) => ({ id: newId(), chord, beats: clampBeats(beats[i]) }));
  return [...items.slice(0, at), ...added, ...items.slice(at)];
}

/**
 * Führt Akkorde nacheinander per Stimmführung, beginnend am Startakkord prev; ohne prev bleibt der erste Akkord
 * unverändert. Gemeinsame Grundlage für das Einfügen mehrerer Akkorde und deren Vorschau – alte Stimmführung für
 * Projekte in der alten Darstellung (`legacyVoicing`); neue Darstellung: `leadInserted` (leading.ts).
 */
export function voiceSequence(prev: Chord | null, chords: Chord[]): Chord[] {
  let notes = prev ? voiceChord(prev) : [];
  return chords.map((c) => {
    const v = notes.length ? voiceLead(notes, c) : c;
    notes = voiceChord(v);
    return v;
  });
}

export interface Reference {
  /** Position des Bezugsakkords; -1 ohne Bezug. */
  index: number;
  ref: Chord | null;
  prev: Chord | null;
}

/**
 * Bezugsakkord der Vorschläge: gewählter Akkord, sonst Anker, sonst der letzte Akkord. IDs, die auf keinen Akkord
 * (mehr) verweisen, werden übergangen. `index` ist die Stelle (auch ein N.C.); `ref` ist der letzte Akkord an bzw. vor
 * ihr, `prev` der Akkord davor – N.C. werden übersprungen.
 */
export function referenceOf(items: TimelineItem[], selectedId: string | null, anchorId: string | null): Reference {
  const find = (id: string | null) => (id ? items.findIndex((i) => i.id === id) : -1);
  let index = find(selectedId);
  if (index < 0) index = find(anchorId);
  if (index < 0) index = items.length - 1;
  if (index < 0) return { index: -1, ref: null, prev: null };
  const at = chordIndexAtOrBefore(items, index);
  const before = at > 0 ? chordIndexAtOrBefore(items, at - 1) : -1;
  return { index, ref: at >= 0 ? items[at].chord : null, prev: before >= 0 ? items[before].chord : null };
}

/** Index des letzten Akkords (kein N.C.) an bzw. vor index; -1 ohne. */
export function chordIndexAtOrBefore(items: readonly TimelineItem[], index: number): number {
  for (let i = Math.min(index, items.length - 1); i >= 0; i--) if (items[i].chord) return i;
  return -1;
}

/** Index des ersten Akkords (kein N.C.) ab index; -1 ohne. */
export function chordIndexAtOrAfter(items: readonly TimelineItem[], index: number): number {
  for (let i = Math.max(0, index); i < items.length; i++) if (items[i].chord) return i;
  return -1;
}

/** Ende (exklusiv) der zusammenhängenden N.C.-Plätze ab index (index selbst, wenn dort kein N.C. steht). */
export function ncRunEnd(items: readonly TimelineItem[], index: number): number {
  let j = Math.max(0, index);
  while (j < items.length && items[j].chord === null) j++;
  return j;
}

/** Ersetzen: Melodie der ersetzten Elemente behalten (nach Startzeit zugeordnet) bzw. mit ihnen löschen. */
export interface ReplaceOptions {
  /** Standard "keep"; Löschen = "drop". */
  melody?: "keep" | "drop";
  /**
   * Bleibt der neue Bereich kürzer als der alte, wird der Rest bis zum alten Ende mit N.C. gefüllt – immer (fill)
   * bzw. sonst nur, wenn dort Noten beginnen (es geht keine Melodie verloren). Ohne Füllung rücken die folgenden
   * Elemente nach.
   */
  fill?: boolean;
}

/**
 * Bereich [from, to] (inklusive) durch neue Akkorde bzw. N.C. ersetzen (Längen paarweise, per clampBeats geklemmt).
 * Eigene Patterns bleiben erhalten: Ein neuer Akkord übernimmt das patternId des ersetzten Akkords mit derselben
 * Startzeit (relativ zum Bereichsanfang); Akkorde ohne solches Gegenstück nutzen das Standard-Pattern (ein N.C.
 * bekommt keins).
 *
 * Tonart- und Taktartwechsel im Bereich gehen je Feld nach Startzeit über: auf den neuen Akkord, der die Startzeit
 * des alten Wechselakkords enthält (mehrere auf denselben → der spätere gilt). Reicht der neue Bereich nicht so weit
 * (auch: Bereich löschen), gilt der letzte solche Wechsel am Folgeakkord weiter, sofern dieser keinen eigenen hat.
 *
 * Melodie: die Noten der ersetzten Elemente gehen nach ihrer Startzeit auf die neuen über; Noten hinter dem Ende der
 * neuen Elemente bekommen N.C.-Plätze bis zum alten Ende (s. `ReplaceOptions`).
 */
export function replaceItems(
  items: TimelineItem[], from: number, to: number, chords: (Chord | null)[], beats: number[], opts: ReplaceOptions = {},
): TimelineItem[] {
  const old = items.slice(from, to + 1);
  const oldStarts = startBeats(old);
  const oldTotal = totalBeats(old);
  const patternAt = new Map<number, string>();
  old.forEach((item, i) => {
    if (item.patternId) patternAt.set(oldStarts[i], item.patternId);
  });
  let t = 0;
  const added = chords.map((chord, i) => {
    const patternId = chord ? patternAt.get(t) : undefined;
    const b = clampBeats(beats[i]);
    t += b;
    const item: TimelineItem = { id: newId(), chord, beats: b };
    return patternId ? { ...item, patternId } : item;
  });
  const notes = opts.melody === "drop" ? [] : absoluteNotes(old);
  if (t < oldTotal && (opts.fill || notes.some((n) => n.start >= t))) {
    for (let rest = oldTotal - t; rest > 0; rest -= MAX_BEATS) added.push({ id: newId(), chord: null, beats: Math.min(rest, MAX_BEATS) });
  }
  if (notes.length) added.splice(0, added.length, ...distributeNotes(added, notes));
  const addedStarts = startBeats(added);
  const rest = items.slice(to + 1);
  for (const field of CHANGE_FIELDS) {
    let carry: ChangeValue | undefined;
    old.forEach((item, i) => {
      const value = item[field];
      if (!value) return;
      const s = oldStarts[i];
      const j = added.findIndex((a, k) => s >= addedStarts[k] && s < addedStarts[k] + a.beats);
      if (j >= 0) added[j] = withChange(added[j], field, value);
      else carry = value;
    });
    if (carry && rest.length && !rest[0][field]) rest[0] = withChange(rest[0], field, carry);
  }
  return [...items.slice(0, from), ...added, ...rest];
}

/**
 * Melodie einer Vorschau (Vorschau = Ergebnis): die klingende Melodie der Folge, wie sie nach dem Übernehmen wäre –
 * remove Elemente ab at durch Elemente der Längen newBeats ersetzt (Noten nach Startzeit wie `replaceItems`) bzw. ohne
 * remove dort eingefügt (ohne Melodie) – im Fenster ab dem Element at − lead (die Vorschau beginnt mit lead Elementen
 * der Folge davor) über length Beats, relativ zum Fensteranfang. Eine vor dem Fenster beginnende, hineinklingende Note
 * beginnt am Fensteranfang (Restlänge).
 */
export function previewMelodyWindow(
  items: TimelineItem[], at: number, remove: number, newBeats: readonly number[], lead: number, length: number,
): AbsNote[] {
  if (!items.some((i) => i.melody?.length)) return [];
  const nulls = newBeats.map(() => null);
  const result = remove > 0 ? replaceItems(items, at, at + remove - 1, nulls, [...newBeats]) : insertItems(items, at, nulls, [...newBeats]);
  const first = Math.max(0, at - lead);
  const ws = first < result.length ? startBeats(result)[first] : totalBeats(result);
  const we = ws + length;
  const out: AbsNote[] = [];
  for (const n of soundingMelody(result)) {
    const s = Math.max(n.start, ws);
    const e = Math.min(n.start + n.beats, we);
    if (e - s > 1e-9) out.push({ ...n, start: s - ws, beats: e - s });
  }
  return out;
}

/**
 * Melodie einer ersetzten Folge auf eine neue Folge übertragen („Timeline ersetzen“): die Noten gehen nach ihrer
 * Startzeit auf die neuen Elemente über; beginnen Noten hinter deren Ende, bekommt der Rest bis zum alten Ende
 * N.C.-Plätze (es geht keine Melodie verloren). Ohne Noten dieselbe Folge.
 */
export function carryMelody(items: TimelineItem[], notes: readonly AbsNote[], oldTotal: number): TimelineItem[] {
  if (!notes.length) return items;
  const out = [...items];
  const t = totalBeats(out);
  if (t < oldTotal && notes.some((n) => n.start >= t)) {
    for (let rest = oldTotal - t; rest > 0; rest -= MAX_BEATS) out.push({ id: newId(), chord: null, beats: Math.min(rest, MAX_BEATS) });
  }
  return distributeNotes(out, notes);
}

/** Indexbereich zwischen zwei IDs (in beliebiger Reihenfolge); null, wenn eine fehlt. */
export function rangeBetween(items: TimelineItem[], a: string | null, b: string | null): { from: number; to: number } | null {
  const i = a ? items.findIndex((x) => x.id === a) : -1;
  const j = b ? items.findIndex((x) => x.id === b) : -1;
  if (i < 0 && j < 0) return null;
  if (i < 0 || j < 0) {
    const k = Math.max(i, j);
    return { from: k, to: k };
  }
  return { from: Math.min(i, j), to: Math.max(i, j) };
}

export function moveItem(items: TimelineItem[], id: string, toIndex: number): TimelineItem[] {
  const from = items.findIndex((i) => i.id === id);
  if (from < 0) return items;
  const rest = items.filter((i) => i.id !== id);
  const target = from < toIndex ? toIndex - 1 : toIndex;
  const at = Math.max(0, Math.min(target, rest.length));
  return [...rest.slice(0, at), items[from], ...rest.slice(at)];
}

/**
 * Entfernt einen Akkord samt seiner Melodie; seine Wechsel (Tonart, Taktart) gehen auf den nächsten Akkord über,
 * sofern dieser keinen eigenen hat.
 */
export function removeItem(items: TimelineItem[], id: string): TimelineItem[] {
  const i = items.findIndex((x) => x.id === id);
  return i < 0 ? items : replaceItems(items, i, i, [], [], { melody: "drop" });
}

/**
 * Länge ändern: die Noten bleiben an ihrer Stelle; wird das Element kürzer, entfallen Noten, deren Beginn hinter dem
 * neuen Ende läge (über das Ende klingende behalten ihre Länge).
 */
export function resizeItem(items: TimelineItem[], id: string, beats: number): TimelineItem[] {
  const b = clampBeats(beats);
  const item = items.find((i) => i.id === id);
  if (!item || item.beats === b) return items;
  return items.map((i) => (i.id === id ? withMelody({ ...i, beats: b }, trimMelody(i.melody, b)) : i));
}

/** Akkord am Element id setzen (null = N.C.; Länge, Wechsel und Melodie bleiben). */
export function updateChord(items: TimelineItem[], id: string, chord: Chord | null): TimelineItem[] {
  return items.map((i) => (i.id === id ? { ...i, chord } : i));
}

/** Neues N.C.-Element (ohne Melodie). */
export function ncItem(beats: number): TimelineItem {
  return { id: newId(), chord: null, beats: clampBeats(beats) };
}

/**
 * N.C.-Plätze hinter dem Ende der Folge bis end (Aufnahme, Schritt-Eingabe): je Takt der dort geltenden Taktart
 * (Takt-Abbildung), der erste füllt den angefangenen Takt, der letzte reicht bis zum Taktende. Ohne Bedarf dasselbe
 * Array.
 */
export function ncPlacesTo(items: TimelineItem[], startMeter: Meter, end: number): TimelineItem[] {
  let t = totalBeats(items);
  if (end <= t) return items;
  const bars = barMap(items, startMeter);
  const last = bars[bars.length - 1];
  const len = barBeats(last.meter);
  let b = last.start;
  while (b <= t) b += len;
  const out = [...items];
  while (t < end) {
    out.push(ncItem(b - t));
    t = b;
    b += len;
  }
  return out;
}

/**
 * Melodie im Zeitraum [start, end) ersetzen (Aufnahme mit bzw. ohne Punch, Schritt-Eingabe, Pause): Noten, die im
 * Zeitraum beginnen, entfallen, eine davor beginnende endet am Zeitraumanfang, die neuen Noten (im Zeitraum, am Ende
 * gekürzt) kommen dazu; hinter dem Ende der Folge entstehen N.C.-Plätze (`ncPlacesTo`). Nichts verschiebt sich. null,
 * wenn die Melodie danach mehr als MAX_NOTES Noten hätte.
 */
export function replaceMelodyRange(
  items: TimelineItem[], startMeter: Meter, start: number, end: number, notes: readonly AbsNote[],
): TimelineItem[] | null {
  const from = Math.max(0, start);
  if (!(end > from)) return items;
  const covered = ncPlacesTo(items, startMeter, end);
  const next = overwriteNotes(absoluteNotes(covered), from, end, notes);
  if (next.length > MAX_NOTES) return null;
  return distributeNotes(covered, next);
}

/**
 * Eine Note bearbeiten bzw. löschen: die Note, die bei start beginnt, wird nach change geändert (`changedNote`: keine
 * andere Note ändert sich, keine N.C.-Plätze; der Besitz folgt der Startzeit) bzw. gelöscht (change = null). null, wenn
 * bei start keine Note beginnt bzw. sich nichts ändert (Grenze erreicht).
 */
export function editMelodyNote(
  items: TimelineItem[], start: number, change: NoteChange | null,
): { items: TimelineItem[]; note: AbsNote | null } | null {
  const all = absoluteNotes(items);
  const k = all.findIndex((n) => Math.abs(n.start - start) < 1e-9);
  if (k < 0) return null;
  if (!change) return { items: distributeNotes(items, all.filter((_, i) => i !== k)), note: null };
  const note = changedNote(all, k, change, totalBeats(items));
  if (!note) return null;
  return { items: distributeNotes(items, all.map((n, i) => (i === k ? note : n))), note };
}

export function assignPattern(items: TimelineItem[], id: string, patternId: string | undefined): TimelineItem[] {
  const item = items.find((i) => i.id === id);
  if (!item || item.patternId === patternId) return items;
  return items.map((i) => {
    if (i.id !== id) return i;
    const { patternId: _old, ...rest } = i;
    return patternId ? { ...rest, patternId } : rest;
  });
}

/** Entfernt Verweise auf ein gelöschtes Pattern. */
export function unassignPattern(items: TimelineItem[], patternId: string): TimelineItem[] {
  if (!items.some((i) => i.patternId === patternId)) return items;
  return items.map((i) => (i.patternId === patternId ? assignPattern([i], i.id, undefined)[0] : i));
}

export function startBeats(items: TimelineItem[]): number[] {
  const out: number[] = [];
  let t = 0;
  for (const i of items) {
    out.push(t);
    t += i.beats;
  }
  return out;
}

/** Akkord, der zum Zeitpunkt beat klingt; null außerhalb der Folge. */
export function itemAt(items: TimelineItem[], beat: number): TimelineItem | null {
  let t = 0;
  for (const i of items) {
    if (beat >= t && beat < t + i.beats) return i;
    t += i.beats;
  }
  return null;
}

/**
 * Akkorde im Bereich [start, end) in Schlägen (Export „Loop-Bereich“): angeschnittene Akkorde werden auf ihren Teil
 * im Bereich gekürzt. Ganzer Bereich → dieselben Einträge.
 *
 * Melodie: Noten ab dem Bereichsanfang wandern mit (Abstände verschoben). Eine Note, die vor dem Bereichsanfang
 * beginnt und in den Bereich hineinklingt – im selben Element oder aus einem Element vor dem Bereich, über den
 * Akkordwechsel gehalten –, beginnt am Bereichsanfang mit ihrer klingenden Restlänge (wie `soundingMelody`:
 * spätestens bis zur nächsten Note) und gehört dem ersten Element im Bereich. So steht im Loop-Leadsheet ab dem Anfang eine
 * Note mit der Restlänge (ohne eingehenden Bogen: links davon steht nichts, ein „gebundener Beginn“ ohne Vorgänger
 * ist nicht üblich) – wie im MIDI-/WAV-Export, der hineinklingende Noten am Bereichsanfang beginnen lässt
 * (`clipEvents`).
 */
export function itemsInRange(items: TimelineItem[], start: number, end: number): TimelineItem[] {
  const out: TimelineItem[] = [];
  let t = 0;
  for (const i of items) {
    const from = Math.max(t, start);
    const to = Math.min(t + i.beats, end);
    if (to > from) out.push(to - from === i.beats ? i : clipMelody({ ...i, beats: to - from }, from - t));
    t += i.beats;
  }
  if (start > 0 && out.length) {
    // klingende Länge wie `soundingMelody`: eine Note endet spätestens mit dem Beginn der nächsten
    const notes = absoluteNotes(items);
    const k = notes.findIndex((n, j) => n.start < start - 1e-9 && Math.min(n.start + n.beats, notes[j + 1]?.start ?? Infinity) > start + 1e-9);
    if (k >= 0) {
      const held = notes[k];
      const stop = Math.min(held.start + held.beats, notes[k + 1]?.start ?? Infinity);
      const note: MelodyNote = { at: 0, beats: stop - start, pitch: held.pitch, velocity: held.velocity };
      out[0] = withMelody(out[0], [note, ...(out[0].melody ?? [])]);
    }
  }
  return out;
}

/**
 * Melodie eines vorn um cut gekürzten Elements: Abstände verschoben; Noten vor dem neuen Anfang entfallen (eine
 * hineinklingende setzt `itemsInRange` wieder ein), ebenso Noten ab dem neuen Ende.
 */
function clipMelody(item: TimelineItem, cut: number): TimelineItem {
  if (!item.melody) return item;
  const notes: MelodyNote[] = [];
  for (const n of item.melody) {
    const at = n.at - cut;
    if (at >= 0 && at < item.beats) notes.push({ ...n, at });
  }
  return withMelody(item, notes);
}

export function totalBeats(items: TimelineItem[]): number {
  return items.reduce((sum, i) => sum + i.beats, 0);
}

/** „Neu führen“ der alten Darstellung (`legacyVoicing`): Kette ab dem ersten Akkord; N.C. werden übersprungen. */
export function revoiceAll(items: TimelineItem[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  let prev: Chord | null = null;
  items.forEach((item) => {
    const chord: Chord | null = item.chord && prev ? voiceLead(voiceChord(prev), item.chord) : item.chord;
    if (chord) prev = chord;
    out.push({ ...item, chord });
  });
  return out;
}

function sameArray<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((x, i) => x === b[i]);
}

/**
 * Gleicher Klang des Akkords: Akkord, Lage, eigene Töne und die Felder der neuen Darstellung, die den Klang bestimmen
 * (`split`, `rotation`, `upper`, `bassOctave`). Spitzenton-Vorgabe und Festnageln steuern nur die Automatik.
 */
export function sameChord(a: Chord | null, b: Chord | null): boolean {
  if (!a || !b) return a === b;
  return (
    a === b ||
    (a.root === b.root &&
      a.quality === b.quality &&
      a.inversion === b.inversion &&
      a.bass === b.bass &&
      a.voicing === b.voicing &&
      a.octave === b.octave &&
      sameArray(a.extensions, b.extensions) &&
      sameArray(a.customNotes, b.customNotes) &&
      !a.split === !b.split &&
      (a.rotation ?? 0) === (b.rotation ?? 0) &&
      sameArray(a.upper, b.upper) &&
      a.bassOctave === b.bassOctave)
  );
}

/** Gleicher Akkord samt Vorgaben der Automatik (Spitzenton, Festnageln) – Verlaufsschritte, Speichern. N.C. = null. */
export function sameChordAll(a: Chord | null, b: Chord | null): boolean {
  if (!a || !b) return a === b;
  return sameChord(a, b) && a.top === b.top && !a.pinned === !b.pinned;
}

const sameOptKey = (a: Key | undefined, b: Key | undefined) => a === b || (!!a && !!b && a.tonic === b.tonic && a.scale === b.scale);
const sameOptMeter = (a: Meter | undefined, b: Meter | undefined) => a === b || (!!a && !!b && metersEqual(a, b));

/** Gleiche Reihenfolge, IDs, Längen, Patterns, Melodie, Tonartwechsel und Akkorde (samt Spitzenton und Festnageln). */
export function sameItems(a: TimelineItem[], b: TimelineItem[]): boolean {
  return sameSound(a, b) && a.every((x, i) => sameOptKey(x.key, b[i].key) && sameChordAll(x.chord, b[i].chord));
}

/**
 * Gleicher Klang: wie sameItems, aber ohne Tonartwechsel (ein Wechsel deutet nur neu – laufende Wiedergabe muss
 * dafür nicht neu starten). Taktartwechsel zählen mit: sie verschieben die Takte und damit die Pattern-Ausrichtung.
 */
export function sameSound(a: TimelineItem[], b: TimelineItem[]): boolean {
  if (a === b) return true;
  return a.length === b.length && a.every((x, i) => sameSoundItem(x, b[i]) && sameOptMeter(x.meter, b[i].meter));
}

/** Gleicher Akkord (bzw. beide N.C.), gleiche ID, Länge, gleiches Pattern und gleiche Melodie (ohne Wechsel). */
function sameSoundItem(x: TimelineItem, y: TimelineItem): boolean {
  return x.id === y.id && x.beats === y.beats && x.patternId === y.patternId && sameChord(x.chord, y.chord) && sameMelody(x.melody, y.melody);
}

/** Gleiche Takt-Abbildung: Anfänge, Längen, Taktarten (mit Gruppierung) und verkürzte Takte. */
export function sameBars(a: readonly Bar[], b: readonly Bar[]): boolean {
  if (a === b) return true;
  return a.length === b.length && a.every((x, i) =>
    x.start === b[i].start && x.length === b[i].length && x.short === b[i].short && metersEqual(x.meter, b[i].meter));
}

/**
 * Gleicher Klang samt Taktraster (Neustart der Wiedergabe, `project.soundItems`): wie sameSound, aber Taktartwechsel
 * zählen nur über die Takt-Abbildung (`aBars`/`bBars` = barMap der Folgen). Ein überflüssig gewordener „Taktanfang
 * hier“ (Wechsel auf die geltende Taktart, der auf einem Taktanfang liegt) ändert weder Takte noch
 * Pattern-Ausrichtung – entfällt er beim Aufräumen, muss nichts neu starten.
 */
export function sameSoundBars(a: TimelineItem[], aBars: readonly Bar[], b: TimelineItem[], bBars: readonly Bar[]): boolean {
  if (!sameBars(aBars, bBars)) return false;
  return a === b || (a.length === b.length && a.every((x, i) => sameSoundItem(x, b[i])));
}

// Wechsel am Akkord (Tonart, Taktart) – gemeinsame Übergabe-Regeln -----------------------

/** Felder für Wechsel am Akkord; beide folgen denselben Regeln beim Löschen, Ersetzen, Verschieben und Einfügen. */
export const CHANGE_FIELDS = ["key", "meter"] as const;
export type ChangeField = (typeof CHANGE_FIELDS)[number];
type ChangeValue = Key | Meter;
type ChangeOf<F extends ChangeField> = NonNullable<TimelineItem[F]>;

/** Akkord mit gesetztem (value) bzw. entferntem (undefined) Wechsel im Feld field (neues Objekt). */
function withChange(item: TimelineItem, field: ChangeField, value: ChangeValue | undefined): TimelineItem {
  if (value) return { ...item, [field]: value } as TimelineItem;
  const next = { ...item };
  delete next[field];
  return next;
}

/** Geltender Wert eines Wechsel-Felds am Index (davor: Anfangswert; dahinter: Wert des letzten Abschnitts). */
function changeAt<F extends ChangeField>(items: TimelineItem[], field: F, start: ChangeOf<F>, index: number): ChangeOf<F> {
  let value = start;
  const last = Math.min(index, items.length - 1);
  for (let i = 0; i <= last; i++) {
    const own = items[i][field];
    if (own) value = own as ChangeOf<F>;
  }
  return value;
}

/**
 * Neue Akkorde [index, index + count) stehen in value, die Stelle davor in before: Wechsel nach value am ersten neuen
 * Akkord; folgt ein Akkord ohne eigenen Wechsel (in diesem Feld), bekommt er einen Wechsel zurück nach before (die
 * Deutung der vorhandenen Akkorde bleibt). Redundante Wechsel entfernen danach die Aufräumregeln.
 */
export function markInsertedChange<F extends ChangeField>(
  items: TimelineItem[], field: F, index: number, count: number, value: ChangeOf<F>, before: ChangeOf<F>,
): TimelineItem[] {
  if (!items[index]) return items;
  const next = [...items];
  next[index] = withChange(next[index], field, value);
  const follow = next[index + count];
  if (follow && !follow[field]) next[index + count] = withChange(follow, field, before);
  return next;
}

/**
 * Verschieben ohne Umdeuten, je Feld (vor dem Aufräumen): An der Quelle geht der Wechsel des Akkords wie beim Löschen
 * auf den nächsten verbleibenden Akkord über (sofern dieser keinen eigenen hat). Am Ziel behält er seinen Wechsel,
 * und der nächste Akkord bekommt (sofern ohne eigenen) einen Rückkehr-Wechsel auf den dort bisher geltenden Wert;
 * ohne Wechsel nimmt er den Wert am Ziel an. null bei unbekannter ID.
 */
function moveRaw(
  items: TimelineItem[], id: string, toIndex: number, fields: { field: ChangeField; start: ChangeValue }[],
): TimelineItem[] | null {
  const from = items.findIndex((i) => i.id === id);
  if (from < 0) return null;
  const item = items[from];
  const rest = items.filter((i) => i.id !== id);
  for (const { field } of fields) {
    const value = item[field];
    if (value && rest[from] && !rest[from][field]) rest[from] = withChange(rest[from], field, value);
  }
  const target = from < toIndex ? toIndex - 1 : toIndex;
  const at = Math.max(0, Math.min(target, rest.length));
  const out = [...rest.slice(0, at), item, ...rest.slice(at)];
  for (const { field, start } of fields) {
    const follow = out[at + 1];
    if (item[field] && follow && !follow[field]) {
      out[at + 1] = withChange(follow, field, changeAt(rest, field, start as never, at));
    }
  }
  return out;
}

// Tonartwechsel ---------------------------------------------------------------

/** Folge mit Anfangstonart (Ergebnis der Wechsel-Funktionen). */
export interface KeyedItems {
  items: TimelineItem[];
  startKey: Key;
}

/** Abschnitt gleicher geltender Tonart: Indizes [start, end). */
export interface KeySection {
  start: number;
  end: number;
  key: Key;
}

/** Geltende Tonart am Index (davor: Anfangstonart; dahinter: Tonart des letzten Abschnitts). */
export function keyAt(items: TimelineItem[], startKey: Key, index: number): Key {
  let key = startKey;
  const last = Math.min(index, items.length - 1);
  for (let i = 0; i <= last; i++) if (items[i].key) key = items[i].key!;
  return key;
}

/** Geltende Tonart jedes Akkords in einem Durchlauf (statt keyAt je Index, O(n²)). */
export function itemKeys(items: TimelineItem[], startKey: Key): Key[] {
  let key = startKey;
  return items.map((item) => (key = item.key ?? key));
}

/** Abschnitte lückenlos über alle Akkorde (ohne Akkorde keine). */
export function keySections(items: TimelineItem[], startKey: Key): KeySection[] {
  const out: KeySection[] = [];
  items.forEach((item, i) => {
    if (i === 0 || item.key) {
      if (out.length) out[out.length - 1].end = i;
      out.push({ start: i, end: items.length, key: i === 0 ? (item.key ?? startKey) : item.key! });
    }
  });
  return out;
}

/** Setzt (key) bzw. entfernt (undefined) den Tonartwechsel am Akkord id; ohne Änderung dasselbe Array. */
export function setItemKey(items: TimelineItem[], id: string, key: Key | undefined): TimelineItem[] {
  const item = items.find((i) => i.id === id);
  if (!item || sameOptKey(item.key, key)) return items;
  return items.map((i) => {
    if (i.id !== id) return i;
    const { key: _old, ...rest } = i;
    return key ? { ...rest, key: { tonic: key.tonic, scale: key.scale } } : rest;
  });
}

/**
 * Neue Akkorde [index, index + count) stehen in key, die Stelle davor in before: Wechsel nach key am ersten neuen
 * Akkord; folgt ein Akkord ohne eigenen Wechsel, bekommt er einen Wechsel zurück nach before (die Deutung der
 * vorhandenen Akkorde bleibt). Redundante Wechsel entfernen danach die Aufräumregeln (`normalizeKeys`).
 */
export function markInsertedKey(items: TimelineItem[], index: number, count: number, key: Key, before: Key): TimelineItem[] {
  if (!items[index]) return items;
  let next = setItemKey(items, items[index].id, key);
  const follow = next[index + count];
  if (follow && !follow.key) next = setItemKey(next, follow.id, before);
  return next;
}

/**
 * Aufräumregeln: Schreibweise per normalizeKey; ein Wechsel am ersten Akkord wird zur Anfangstonart; ein Wechsel auf
 * die ohnehin geltende Tonart entfällt. Idempotent; ohne Änderung dieselben Arrays bzw. Objekte.
 */
export function normalizeKeys(items: TimelineItem[], startKey: Key): KeyedItems {
  let start = startKey;
  const first = items[0]?.key;
  const startNorm = normalizeKey(first ?? startKey);
  if (first || startNorm.tonic !== startKey.tonic) start = startNorm;
  let out: TimelineItem[] | null = null;
  let current = start;
  items.forEach((item, i) => {
    if (!item.key) return;
    const norm = normalizeKey(item.key);
    let next: TimelineItem;
    if (i === 0 || keysEqual(norm, current)) {
      const { key: _drop, ...rest } = item;
      next = rest;
    } else {
      next = norm.tonic === item.key.tonic ? item : { ...item, key: norm };
      current = norm;
    }
    if (next !== item) {
      out ??= [...items];
      out[i] = next;
    }
  });
  return { items: out ?? items, startKey: start };
}

/**
 * Verschiebt einen Akkord, ohne die übrigen umzudeuten: An der Quelle geht sein Wechsel wie beim Löschen auf den
 * nächsten verbleibenden Akkord über (sofern dieser keinen eigenen hat). Am Ziel behält er seinen Wechsel, und der
 * nächste Akkord bekommt (sofern ohne eigenen) einen Rückkehr-Wechsel in die dort bisher geltende Tonart; ohne
 * Wechsel nimmt er die Tonart am Ziel an. Danach bereinigt (an Position 0 wird sein Wechsel zur Anfangstonart).
 */
export function moveItemKeyed(items: TimelineItem[], startKey: Key, id: string, toIndex: number): KeyedItems {
  const out = moveRaw(items, id, toIndex, [{ field: "key", start: startKey }]);
  return out ? normalizeKeys(out, startKey) : { items, startKey };
}

/**
 * Verschieben mit Tonart- und Taktartwechseln (Store): wie `moveItemKeyed`, für beide Felder unabhängig; danach
 * beide Aufräumregeln (`normalizeChanges`).
 */
export function moveItemChanged(items: TimelineItem[], startKey: Key, startMeter: Meter, id: string, toIndex: number): ChangedItems {
  const out = moveRaw(items, id, toIndex, [{ field: "key", start: startKey }, { field: "meter", start: startMeter }]);
  return out ? normalizeChanges(out, startKey, startMeter) : { items, startKey, startMeter };
}

/** Index nach dem Abschnitt, in dem index liegt (nächster Akkord mit eigenem Wechsel bzw. Ende). */
function sectionEnd(items: TimelineItem[], index: number): number {
  for (let j = index + 1; j < items.length; j++) if (items[j].key) return j;
  return items.length;
}

/** Setzt die Tonart ab index (am ersten Akkord: Anfangstonart) – nur neu deuten; bereinigt. */
export function setKeyAt(items: TimelineItem[], startKey: Key, index: number, key: Key): KeyedItems {
  if (index <= 0 || index >= items.length) return normalizeKeys(index <= 0 ? setFirst(items) : items, index <= 0 ? key : startKey);
  return normalizeKeys(setItemKey(items, items[index].id, key), startKey);
}

/** Ohne Wechsel am ersten Akkord (die Anfangstonart ersetzt ihn). */
const setFirst = (items: TimelineItem[]) => (items[0]?.key ? setItemKey(items, items[0].id, undefined) : items);

/**
 * „Tonart ab hier … transponieren“: setzt die Tonart key ab index (am ersten Akkord: Anfangstonart) und verschiebt
 * alle Akkorde vom Index bis vor den nächsten Wechsel um das Intervall alte → neue Tonika (kürzester Weg, ±6); die
 * Stufen bleiben, Schreibweise in der neuen Tonart. Bereinigt.
 */
export function transposeSection(items: TimelineItem[], startKey: Key, index: number, key: Key): KeyedItems {
  if (index < 0 || index >= items.length) return normalizeKeys(items, startKey);
  const oldKey = keyAt(items, startKey, index);
  const newKey = normalizeKey(key);
  const semis = effectiveSemis(chroma(newKey.tonic) - chroma(oldKey.tonic));
  const end = sectionEnd(items, index);
  // Melodie um dieselben Halbtöne; N.C. bleibt N.C.
  const moved = items.map((item, i) => (i >= index && i < end ? transposedItem(item, semis, newKey, oldKey) : item));
  return setKeyAt(moved, startKey, index, newKey);
}

/**
 * „Auswahl transponieren“: Akkorde [from, to] um semis Halbtöne (kürzester Weg, ±6); die Auswahl wird ein eigener
 * Abschnitt in der transponierten Tonart – Stufen und Funktionen bleiben, wo immer sie liegt:
 * 1. Der erste gewählte Akkord bekommt einen Wechsel in die transponierte bisher geltende Tonart (`transposeKey`);
 *    Wechsel innerhalb der Auswahl werden mittransponiert.
 * 2. Nach der Auswahl gilt die bisherige Tonart weiter (Rückkehr-Wechsel am Folgeakkord, falls er keinen eigenen hat).
 * 3. Beginnt die Auswahl beim ersten Akkord, wird stattdessen die Anfangstonart transponiert (ganze Folge: nur sie
 *    ändert sich, kein Wechsel).
 * 4. Danach Aufräumregeln: wird ein transponierter Abschnitt gleich dem vorigen, entfällt sein Wechsel.
 * Schreibweise je Akkord nach Stufe in der transponierten Tonart. 0 Halbtöne bzw. ungültiger Bereich → unverändert.
 */
export function transposeItems(items: TimelineItem[], startKey: Key, from: number, to: number, semis: number): KeyedItems {
  const eff = effectiveSemis(semis);
  if (eff === 0 || from < 0 || to < from || to >= items.length) return { items, startKey };
  const oldKeys = itemKeys(items, startKey);
  const newStart = from === 0 ? transposeKey(startKey, eff) : startKey;
  const moved = items.map((item, i) => {
    if (i < from || i > to) return i === to + 1 && !item.key ? { ...item, key: oldKeys[i] } : item;
    const key = i === from && from > 0 ? transposeKey(oldKeys[i], eff) : item.key && transposeKey(item.key, eff);
    const next = transposedItem(item, eff, transposeKey(oldKeys[i], eff), oldKeys[i]);
    return key ? { ...next, key } : next;
  });
  return normalizeKeys(moved, newStart);
}

/** Element transponiert: Akkord (N.C. bleibt) und Melodie um semis Halbtöne (außerhalb 0–127 oktaviert). */
function transposedItem(item: TimelineItem, semis: number, to: Key, from: Key): TimelineItem {
  const chord = item.chord && transposeChord(item.chord, semis, to, from);
  const melody = transposeNotes(item.melody, semis);
  return melody ? { ...item, chord, melody } : { ...item, chord };
}

// Taktartwechsel -----------------------------------------------------

/** Folge mit Anfangstonart und Anfangstaktart (Ergebnis der Funktionen, die beide Wechsel-Felder behandeln). */
export interface ChangedItems extends KeyedItems {
  startMeter: Meter;
}

/** Folge mit Anfangstaktart. */
export interface MeteredItems {
  items: TimelineItem[];
  startMeter: Meter;
}

/** Abschnitt gleicher geltender Taktart: Indizes [start, end). */
export interface MeterSection {
  start: number;
  end: number;
  meter: Meter;
}

/** Geltende Taktart am Index (davor: Anfangstaktart; dahinter: Taktart des letzten Abschnitts). */
export function meterAt(items: TimelineItem[], startMeter: Meter, index: number): Meter {
  return changeAt(items, "meter", startMeter, index);
}

/** Geltende Taktart jedes Akkords in einem Durchlauf. */
export function itemMeters(items: TimelineItem[], startMeter: Meter): Meter[] {
  let meter = startMeter;
  return items.map((item) => (meter = item.meter ?? meter));
}

/** Abschnitte lückenlos über alle Akkorde (ohne Akkorde keine). */
export function meterSections(items: TimelineItem[], startMeter: Meter): MeterSection[] {
  const out: MeterSection[] = [];
  items.forEach((item, i) => {
    if (i === 0 || item.meter) {
      if (out.length) out[out.length - 1].end = i;
      out.push({ start: i, end: items.length, meter: i === 0 ? (item.meter ?? startMeter) : item.meter! });
    }
  });
  return out;
}

/** Setzt (meter, normalisiert) bzw. entfernt (undefined) den Taktartwechsel am Akkord id; ohne Änderung dasselbe Array. */
export function setItemMeter(items: TimelineItem[], id: string, meter: Meter | undefined): TimelineItem[] {
  const item = items.find((i) => i.id === id);
  if (!item || (item.meter ? !!meter && metersEqual(item.meter, meter) && isNormalMeter(item.meter) : !meter)) return items;
  return items.map((i) => (i.id === id ? withChange(i, "meter", meter && normalizeMeter(meter)) : i));
}

/**
 * Aufräumregeln: Gruppierung normalisiert (`normalizeMeter`); ein Wechsel am ersten Akkord wird zur Anfangstaktart; ein
 * Wechsel auf die ohnehin geltende Taktart (inkl. Gruppierung) entfällt nur, wenn der Akkord ohne ihn ohnehin auf einem
 * Taktanfang läge – sonst bleibt er („Taktanfang hier“: mit ihm beginnt ein Takt, der davor ist verkürzt), damit
 * Löschen und Verschieben das Taktraster dahinter nicht verschieben. Das Taktraster bleibt beim Aufräumen unverändert.
 * Idempotent; ohne Änderung dieselben Arrays bzw. Objekte.
 */
export function normalizeMeters(items: TimelineItem[], startMeter: Meter): MeteredItems {
  const first = items[0]?.meter;
  const start = first || !isNormalMeter(startMeter) ? normalizeMeter(first ?? startMeter) : startMeter;
  let out: TimelineItem[] | null = null;
  let current = start;
  /** Anfang des laufenden Abschnitts (Takte voll ab hier) und Startzeit des Akkords, in Vierteln. */
  let section = 0;
  let t = 0;
  items.forEach((item, i) => {
    const at = t;
    t += item.beats;
    if (!item.meter) return;
    let next: TimelineItem;
    if (i === 0 || (metersEqual(item.meter, current) && (at - section) % barBeats(current) === 0)) {
      next = withChange(item, "meter", undefined);
    } else {
      next = isNormalMeter(item.meter) ? item : withChange(item, "meter", normalizeMeter(item.meter));
      current = next.meter!;
      section = at;
    }
    if (next !== item) {
      out ??= [...items];
      out[i] = next;
    }
  });
  return { items: out ?? items, startMeter: start };
}

/** Akkorde mit Taktartwechseln je Akkord (fehlend bzw. undefined = keiner; Vorschau der Reharmonisierung). */
export function withMeters(items: TimelineItem[], meters?: readonly (Meter | undefined)[]): TimelineItem[] {
  return meters ? items.map((it, i) => (meters[i] ? withChange(it, "meter", meters[i]) : it)) : items;
}

/** Beide Aufräumregeln (Tonart, Taktart) – unabhängig voneinander. */
export function normalizeChanges(items: TimelineItem[], startKey: Key, startMeter: Meter): ChangedItems {
  const keyed = normalizeKeys(items, startKey);
  const metered = normalizeMeters(keyed.items, startMeter);
  return { items: metered.items, startKey: keyed.startKey, startMeter: metered.startMeter };
}

/**
 * Setzt die Taktart ab index (am ersten Akkord bzw. ohne Akkorde: Anfangstaktart); bereinigt. Gespeichert wird immer
 * eine Kopie (meter kann ein `$state`-Proxy der Oberfläche sein).
 */
export function setMeterAt(items: TimelineItem[], startMeter: Meter, index: number, meter: Meter): MeteredItems {
  if (index <= 0 || index >= items.length) {
    if (index > 0) return normalizeMeters(items, startMeter);
    const first = items[0]?.meter ? setItemMeter(items, items[0].id, undefined) : items;
    return normalizeMeters(first, normalizeMeter(meter));
  }
  return normalizeMeters(setItemMeter(items, items[index].id, meter), startMeter);
}

/**
 * Ein Takt der Folge (Beats in Vierteln): Anfang, Länge, geltende Taktart, verkürzt (vor einem Wechsel nicht voll
 * geworden) und die Zählzeiten (absolut, nur die im Takt enthaltenen).
 */
export interface Bar {
  start: number;
  length: number;
  meter: Meter;
  short: boolean;
  pulses: number[];
}

/**
 * Takt-Abbildung der Folge: lückenlos ab 0; jeder Wechselakkord beginnt einen Takt, der Takt davor ist `short`, wenn er
 * nicht voll wurde; der letzte Takt ist voll lang (reicht ggf. über das Ende der Folge hinaus). Ohne Akkorde: ein Takt
 * der Anfangstaktart. Ein Wechsel am ersten Akkord gilt als Anfangstaktart.
 */
export function barMap(items: TimelineItem[], startMeter: Meter): Bar[] {
  const sections: { start: number; meter: Meter }[] = [];
  let t = 0;
  items.forEach((item, i) => {
    if (i === 0) sections.push({ start: 0, meter: item.meter ?? startMeter });
    else if (item.meter) sections.push({ start: t, meter: item.meter });
    t += item.beats;
  });
  if (!sections.length) sections.push({ start: 0, meter: startMeter });
  const bars: Bar[] = [];
  sections.forEach((sec, s) => {
    const next = sections[s + 1];
    const end = next ? next.start : t;
    const full = barBeats(sec.meter);
    const counts = pulses(sec.meter);
    let b = sec.start;
    do {
      const short = !!next && b + full > end;
      const length = short ? end - b : full;
      bars.push({ start: b, length, meter: sec.meter, short, pulses: counts.filter((p) => p < length).map((p) => b + p) });
      b += length;
    } while (b < end);
  });
  return bars;
}

/** Index des Takts, der beat enthält (binäre Suche); davor 0, hinter dem Ende der letzte Takt; ohne Takte 0. */
export function barIndexAt(bars: readonly Bar[], beat: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].start <= beat) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}
