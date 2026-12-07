import {
  analyze, chordKey, displayChord, type Analysis, type AnalysisKind, type Chord, type HarmonicFunction, type Key,
} from "../theory";
import type { TimelineItem } from "../store/progression";
import { chordKeys, type BarEvent, type LeadsheetBar, type LeadsheetLine, type NotePart } from "./layout";
import { barAccidentals, type StaffChord } from "./staff";

/** Ein Eintrag der Griffbild-Leiste: angezeigter Akkord und sein eindeutiger Schlüssel (`chordKey`). */
export interface StripEntry {
  key: string;
  chord: Chord;
}

/**
 * Griffbild-Leiste: jedes vorkommende Akkordsymbol einmal, in der Reihenfolge des ersten Auftretens.
 * Gleich ist, was denselben Akkordschlüssel hat (Voicing, Lage, Umkehrung zählen nicht; eigene Töne → erkannter
 * Akkord wie überall in der Anzeige).
 */
export function symbolStrip(items: readonly TimelineItem[]): StripEntry[] {
  const seen = new Set<string>();
  const out: StripEntry[] = [];
  for (const item of items) {
    if (!item.chord) continue;
    const chord = displayChord(item.chord);
    const key = chordKey(chord);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, chord });
  }
  return out;
}

/** Kurzform unter dem Akkord: Funktion (leitereigen, Dominante aus harmonisch Moll) bzw. Art des Akkords. */
export type LeadsheetTag = HarmonicFunction | Exclude<AnalysisKind, "diatonic" | "harmonicMinorDominant">;

export function analysisTag(a: Analysis): LeadsheetTag | null {
  if (a.kind === "diatonic" || a.kind === "harmonicMinorDominant") return a.func;
  return a.kind;
}

/** Stufe und Kurzform je Akkord (Text in der Oberflächensprache baut i18n); N.C. hat keine Stufe (roman leer). */
export interface LeadsheetLabel {
  roman: string;
  tag: LeadsheetTag | null;
}

/**
 * Beschriftung je Akkord: Analyse des angezeigten Akkords in seiner geltenden Tonart (`startKey` = Anfangstonart,
 * Wechsel an den Akkorden; wie Timeline und Text-Export).
 */
export function leadsheetLabels(items: readonly TimelineItem[], startKey: Key): LeadsheetLabel[] {
  const { keys } = chordKeys(items, startKey);
  return items.map((item, i) => {
    if (!item.chord) return { roman: "", tag: null };
    const a = analyze(displayChord(item.chord), keys[i]);
    return { roman: a.roman, tag: analysisTag(a) };
  });
}

/** Ein Notenwert eines Ereignisses mit seinem Akkord im Klaviersystem. */
export interface VoicedPart {
  part: NotePart;
  /** Akkord mit Vorzeichen relativ zur Vorzeichnung (`keyAccidental`); null bei Pausen. */
  staff: StaffChord | null;
  /** An den vorigen Notenwert übergebunden (Fortsetzung, auch über Takt- und Zeilengrenzen). */
  tiedIn: boolean;
}

export interface VoicedEvent {
  event: BarEvent;
  parts: VoicedPart[];
}

/**
 * Voicing-Modus: je Ereignis und Notenwert der Akkord im Klaviersystem. `staffOf(i, key)` = staffChord des Akkords i
 * (klingende Töne) in der Schreibweise der Tonart `key` – hier immer die notierte Tonart des Takts (`bar.key`).
 * Vorzeichen gelten bis zum Taktende relativ zur Vorzeichnung des Takts; übergebundene Notenwerte tragen keine
 * (barAccidentals).
 */
export function voiceBar(bar: LeadsheetBar, staffOf: (itemIndex: number, key: Key) => StaffChord): VoicedEvent[] {
  const chords: StaffChord[] = [];
  const tied: boolean[] = [];
  for (const e of bar.events) {
    if (e.kind !== "chord" || e.nc) continue;
    const staff = staffOf(e.itemIndex, bar.key);
    e.parts.forEach((_, pi) => {
      chords.push(staff);
      tied.push(!(e.start && pi === 0));
    });
  }
  const marked = barAccidentals(chords, bar.key, tied);
  let n = 0;
  return bar.events.map((event) => ({
    event,
    parts: event.parts.map((part, pi) => {
      if (event.kind !== "chord" || event.nc) return { part, staff: null, tiedIn: false };
      const i = n++;
      return { part, staff: marked[i], tiedIn: tied[i] };
    }),
  }));
}

/** Beginnt die Zeile mit der Fortsetzung eines Akkords aus der Vorzeile (Haltebogen vom Zeilenanfang)? */
export function lineStartsTied(line: LeadsheetLine): boolean {
  const first = line.bars[0]?.events[0];
  return !!first && first.kind === "chord" && !first.start && !first.nc;
}

/** Lage eines Takts in der Zeile (Zeichenkoordinaten). */
export interface BarBox {
  x: number;
  width: number;
}

/**
 * Taktbreiten einer Zeile: zuzüglich ihrer Zusatzbreite – `extras` als Zahl: nur der erste Takt (Schlüssel/
 * Vorzeichnung); als Liste: je Takt (z. B. Vorzeichen- oder Taktartwechsel mitten in der Zeile). Ohne `lengths` alle
 * Takte gleich breit; mit `lengths` (Viertel je Takt) proportional zur Länge, mindestens wie ein Viertel.
 * Eine kürzere letzte Zeile behält den Maßstab einer vollen Zeile (bei Längen: aus Takten derselben mittleren Länge)
 * und endet früher.
 */
export function lineGeometry(
  count: number, barsPerLine: number, x0: number, width: number, extras: number | readonly number[],
  lengths?: readonly number[],
): BarBox[] {
  const extra = (i: number) => (typeof extras === "number" ? (i === 0 ? extras : 0) : (extras[i] ?? 0));
  const weight = (i: number) => (lengths ? Math.max(1, lengths[i] ?? 1) : 1);
  let total = 0;
  let weights = 0;
  for (let i = 0; i < count; i++) {
    total += extra(i);
    weights += weight(i);
  }
  const lineWeights = count > 0 ? (weights * Math.max(1, barsPerLine)) / count : 1;
  const unit = (width - total) / Math.max(lineWeights, 1e-9);
  const boxes: BarBox[] = [];
  let x = x0;
  for (let i = 0; i < count; i++) {
    const w = unit * weight(i) + extra(i);
    boxes.push({ x, width: w });
    x += w;
  }
  return boxes;
}
