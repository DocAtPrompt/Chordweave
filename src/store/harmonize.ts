// Harmonisieren in der Folge, rein: Akkordwechsel-Raster aus der Takt-Abbildung, Bereich mit Kontext (Akkord
// davor/danach, festgenagelte Akkorde als Fixpunkte), Ersetzen der Elemente (Noten, Tonart- und Taktartwechsel nach
// Startzeit) und Stimmführung unter der Melodie bzw. mit der Melodie als Spitzenton.
import { metersEqual, splitBar } from "../meter";
import type { Meter } from "../meter";
import {
  chordIntervals, chordKey, chroma, detectKey, harmonize, harmonyAlternatives, normalizeKey, semitones, voiceChord,
  type HarmonyAlternative, type KeyDetection, leadSequence, type Chord, type HarmonizedChord, type HarmonyContext, type HarmonyUnit,
  type HarmonizeInput, type Harmonization, type HarmonyVariant, type HarmonizeWork, type Key, type LeadStyle, type MelodyBeat, type MelodyLimit, minHarmonyChords,
} from "../theory";
import { distributeNotes, soundingMelody, type AbsNote } from "./melody";
import { accentIn } from "./melodyFit";
import {
  barMap, itemKeys, keyAt, meterAt, keySections, markInsertedKey, normalizeKeys, replaceItems, setKeyAt, startBeats, totalBeats,
  type Bar, type KeyedItems, type TimelineItem,
} from "./progression";
import { toSplit } from "./leading";

/** Akkordwechsel: je Takt (Vorgabe), je ½ Takt, je Zählzeit, frei nach der Melodie. */
export type HarmonyRhythm = "bar" | "half" | "pulse" | "free";
export const HARMONY_RHYTHMS: readonly HarmonyRhythm[] = ["bar", "half", "pulse", "free"];

const EPS = 1e-9;

/**
 * Raster der Akkordwechsel in [start, end): Takte der Takt-Abbildung, je nach Rhythmus geteilt (½ Takt nach `splitBar`,
 * Zählzeit nach `Bar.pulses`; „frei“ = Zählzeiten, die Engine fasst zusammen); zusätzlich geteilt an Tonart- und
 * Taktartwechseln (`changeStarts`, harte Grenzen: auch „frei“ fasst nicht darüber zusammen). Verkürzte Takte werden nach
 * ihrer Länge geschnitten.
 */
export function harmonyUnits(
  bars: readonly Bar[], start: number, end: number, rhythm: HarmonyRhythm, keyAt: (beat: number) => Key,
  changeStarts: readonly number[] = [],
): HarmonyUnit[] {
  type Point = { at: number; bar: number; boundary: 1 | 2 | 3; hard?: boolean };
  const points: Point[] = [];
  bars.forEach((bar, b) => {
    const barEnd = bar.start + bar.length;
    if (barEnd <= start + EPS || bar.start >= end - EPS) return;
    points.push({ at: bar.start, bar: b, boundary: 3 });
    const half = bar.start + splitBar(bar.meter, 2)[0];
    if (rhythm !== "bar" && half < barEnd - EPS) points.push({ at: half, bar: b, boundary: 2 });
    if (rhythm === "pulse" || rhythm === "free") {
      for (const p of bar.pulses) if (p > bar.start + EPS && Math.abs(p - half) > EPS) points.push({ at: p, bar: b, boundary: 1 });
    }
  });
  for (const k of changeStarts) {
    if (k > start + EPS && k < end - EPS) {
      const b = bars.findIndex((bar) => k >= bar.start - EPS && k < bar.start + bar.length - EPS);
      points.push({ at: k, bar: Math.max(0, b), boundary: 3, hard: true });
    }
  }
  const sorted = points
    .map((p) => (p.at < start ? { ...p, at: start, boundary: 3 as const } : p))
    .sort((a, b) => a.at - b.at || b.boundary - a.boundary || Number(!!b.hard) - Number(!!a.hard))
    .filter((p, i, all) => i === 0 || p.at > all[i - 1].at + EPS);
  if (!sorted.length || sorted[0].at > start + EPS) sorted.unshift({ at: start, bar: 0, boundary: 3 });
  return sorted
    .filter((p) => p.at < end - EPS)
    .map((p, i, all) => {
      const to = i + 1 < all.length ? all[i + 1].at : end;
      return { start: p.at, beats: to - p.at, key: keyAt(p.at), bar: p.bar, boundary: p.boundary, ...(p.hard ? { hard: true } : {}) };
    });
}

export interface HarmonizeOptions {
  variant: HarmonyVariant;
  rhythm: HarmonyRhythm;
  seed?: number;
  /** Lösungen anderer Stufen bzw. früherer Würfe, von denen sich das Ergebnis unterscheiden soll. */
  avoid?: readonly (readonly HarmonizedChord[])[];
  /** Festgenagelte Akkorde im Bereich behalten (Fixpunkte; Vorgabe an). */
  keepPinned?: boolean;
  /** Stil der Stimmführung (null = „Aus“: Lagen wie gesetzt, Oktave 4). */
  style: LeadStyle | null;
  /** „Melodie als Spitzenton“. */
  melodyAsTop?: boolean;
  /** Arbeitsmaß der Suche (Laufzeit-Tests ohne Uhr). */
  work?: HarmonizeWork;
  /** Zwischenspeicher der Suche (Store: Varianten im Reiter). */
  memo?: HarmonizeMemo;
}

/** Höchstzahl der Einträge im Zwischenspeicher. */
export const MEMO_ENTRIES = 256;
/**
 * Höchstzahl der gespeicherten Akkorde über alle Einträge: ein Eintrag einer langen Folge hält bis zu 512 Akkorde samt
 * Gründen – nach Einträgen allein konnten es nach einigen Melodie-Änderungen Zehntausende sein. 8192 ≈ 16 Ergebnisse
 * über 512 Elemente (fünf Stufen samt Neu würfeln und Alternativen einer langen Folge).
 */
export const MEMO_CHORDS = 8192;

/**
 * Schlüssel des Zwischenspeichers aus dem Text der Eingaben (der Text selbst wäre bei 512 Takten ≈ 80–120 KB je
 * Eintrag): Länge und zwei 53-Bit-Hashes (cyrb53 mit zwei Startwerten) – eine Kollision ist bei höchstens
 * `MEMO_ENTRIES` Einträgen praktisch ausgeschlossen.
 */
export function memoKey(text: string): string {
  return `${text.length.toString(36)}:${cyrb53(text, 0).toString(36)}:${cyrb53(text, 0x9e3779b9).toString(36)}`;
}

function cyrb53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Zwischenspeicher der Suche je Teilstrecke: Schlüssel = alle Eingaben der Suche (Raster samt Tonarten und harten
 * Grenzen, Takte mit Taktart, Melodie um den Bereich, Akkord davor/danach, Anfang/Schluss, Stufe, Rhythmus, Seed,
 * Abstand), gehasht (`memoKey`). Pattern-, Transport- und andere Änderungen ändern ihn nicht – dann wird nicht neu
 * gesucht, nur die Folge neu zusammengesetzt und geführt (billig). Höchstens `limit` Einträge und `chordLimit` Akkorde
 * (die ältesten fallen heraus; der neueste bleibt immer).
 */
export class HarmonizeMemo {
  private map = new Map<string, Harmonization>();
  private chords = 0;
  /** Gerechnete Suchen (Fehlgriffe) – Tests. */
  searches = 0;
  constructor(private readonly limit = MEMO_ENTRIES, private readonly chordLimit = MEMO_CHORDS) {}

  get(text: string, compute: () => Harmonization): Harmonization {
    const key = memoKey(text);
    let h = this.map.get(key);
    if (h) {
      this.map.delete(key);
      this.map.set(key, h);
    } else {
      this.searches++;
      h = compute();
      this.map.set(key, h);
      this.chords += h.chords.length;
      while (this.map.size > 1 && (this.map.size > this.limit || this.chords > this.chordLimit)) {
        const oldest = this.map.keys().next().value!;
        this.chords -= this.map.get(oldest)!.chords.length;
        this.map.delete(oldest);
      }
    }
    return copyHarmonization(h);
  }

  /** Größe (Tests): Einträge, gespeicherte Akkorde, längster Schlüssel. */
  stats(): { entries: number; chords: number; keyLength: number } {
    let keyLength = 0;
    for (const k of this.map.keys()) keyLength = Math.max(keyLength, k.length);
    return { entries: this.map.size, chords: this.chords, keyLength };
  }

  clear(): void {
    this.map.clear();
    this.chords = 0;
  }
}

const copyHarmonization = (h: Harmonization): Harmonization => ({
  cost: h.cost,
  chords: h.chords.map((c) => ({
    ...c, chord: { ...c.chord, extensions: [...c.chord.extensions] }, key: { ...c.key }, reason: { ...c.reason, options: [...c.reason.options] },
  })),
});

export interface HarmonizeResult {
  /** Die ganze Folge nach dem Ersetzen. */
  items: TimelineItem[];
  /** Die neuen Akkorde (absolut, mit Gründen) – Grundlage der Anzeige und von `avoid`. */
  chords: HarmonizedChord[];
  /** Indexbereich der neuen Elemente in `items` (inklusive). */
  from: number;
  to: number;
  /**
   * Der ganze Bereich nach dem Ersetzen (inklusive, samt festgenagelter Akkorde am Rand): Vorschau und Auswahl nach dem
   * Übernehmen.
   */
  rangeFrom: number;
  rangeTo: number;
}

/**
 * Nach dem Element i folgt kein Akkord und keine Melodie mehr (nur leere N.C.-Plätze): der Bereich endet musikalisch am
 * Folgenende, also Schluss auf der Tonika.
 */
const nothingAfter = (items: readonly TimelineItem[], i: number): boolean =>
  items.slice(i + 1).every((it) => !it.chord && !it.melody?.length);

const chordBefore = (items: readonly TimelineItem[], keys: readonly Key[], i: number): HarmonyContext | null => {
  for (let j = i - 1; j >= 0; j--) if (items[j].chord) return { chord: items[j].chord!, key: keys[j] };
  return null;
};
const chordAfter = (items: readonly TimelineItem[], keys: readonly Key[], i: number): HarmonyContext | null => {
  for (let j = i + 1; j < items.length; j++) if (items[j].chord) return { chord: items[j].chord!, key: keys[j] };
  return null;
};

/**
 * Melodie über jedem Element: tiefster Melodieton, der während des Elements klingt (Spitzenton darunter), und mit
 * „Melodie als Spitzenton“ der Melodieton am Anfang bzw. der erste im Element, sofern er Akkordton ist.
 */
export function melodyLimits(items: readonly TimelineItem[], asTop = false): (MelodyLimit | undefined)[] {
  const notes = soundingMelody(items as TimelineItem[]);
  const starts = startBeats(items as TimelineItem[]);
  return items.map((item, i) => {
    if (!item.chord) return undefined;
    const s = starts[i];
    const e = s + item.beats;
    const inside = notes.filter((n) => n.start < e - EPS && n.start + n.beats > s + EPS);
    if (!inside.length) return undefined;
    const ceiling = Math.min(...inside.map((n) => n.pitch));
    if (!asTop) return { ceiling };
    const first = inside[0];
    const root = chroma(item.chord.root);
    const pcs = chordIntervals(item.chord).map((iv) => (root + semitones(iv)) % 12);
    return pcs.includes(((first.pitch % 12) + 12) % 12) ? { ceiling, top: first.pitch } : { ceiling };
  });
}

/**
 * Führt die Akkorde [from, to] (Element-Indizes, inklusive) neu unter der Melodie; die übrigen sind Fixpunkte. Ohne
 * Stil (Aus) bleiben die Akkorde, wie sie sind.
 */
export function leadUnderMelody(
  items: TimelineItem[], from: number, to: number, style: LeadStyle | null, startKey: Key, asTop = false,
): TimelineItem[] {
  if (!style) return items;
  const keys = itemKeys(items, startKey);
  const limits = melodyLimits(items, asTop);
  const at: number[] = [];
  items.forEach((it, i) => it.chord && at.push(i));
  const chords = at.map((i) => items[i].chord!);
  const lo = at.findIndex((i) => i >= from);
  if (lo < 0) return items;
  let hi = at.findIndex((i) => i > to);
  if (hi < 0) hi = at.length;
  const led = leadSequence(chords, style, {
    from: lo, to: hi, keys: at.map((i) => keys[i]), melody: at.map((i) => limits[i]),
  });
  const out = [...items];
  at.forEach((i, k) => {
    if (k >= lo && k < hi) out[i] = { ...out[i], chord: led[k] };
  });
  return out;
}

/**
 * Optionen nach der Melodie (Jazzig) liegen im Voicing oben; passt ein nicht festgenagelter Akkord in [from, to] mit
 * ihnen nicht unter die Melodie (und die Melodie ist nicht sein Spitzenton), trägt die Melodie die Spannung allein: der
 * Akkord verliert die Optionen und der Bereich wird neu geführt (nie über die Melodie). Gemeinsam für das Harmonisieren
 * und das Ersetzen an einer Stelle; `stripped` = die Indizes ohne Optionen.
 */
export function fitOptionsUnderMelody(
  items: TimelineItem[], from: number, to: number, style: LeadStyle | null, startKey: Key, asTop = false,
): { items: TimelineItem[]; stripped: number[] } {
  if (!style) return { items, stripped: [] };
  const limits = melodyLimits(items, asTop);
  const stripped: number[] = [];
  let out = items;
  for (let i = from; i <= to; i++) {
    const c = out[i]?.chord;
    const lim = limits[i];
    if (!c || !c.extensions.length || lim?.ceiling === undefined || c.pinned) continue;
    const notes = voiceChord(c);
    const top = notes[notes.length - 1];
    if (top < lim.ceiling || top === lim.top) continue;
    if (out === items) out = [...items];
    out[i] = { ...out[i], chord: { ...c, extensions: [] } };
    stripped.push(i);
  }
  return { items: stripped.length ? leadUnderMelody(out, from, to, style, startKey, asTop) : items, stripped };
}

/**
 * Harmonisiert die Elemente [from, to] (inklusive; Akkorde und/oder N.C.) in der Stufe: Raster aus der Takt-Abbildung,
 * Tonart je Stelle, Kontext = Akkord davor/danach, festgenagelte Akkorde (mit `keepPinned`) bleiben als Fixpunkte und
 * teilen den Bereich. Ersetzt die Elemente (Noten, Tonart- und Taktartwechsel nach Startzeit) und führt die neuen
 * Akkorde unter der Melodie.
 */
export function harmonizeItems(
  items: TimelineItem[], meter: Meter, key: Key, from: number, to: number, opts: HarmonizeOptions,
): HarmonizeResult {
  return harmonizeSetup(setupOf(items, meter, key, from, to, opts), opts);
}

/**
 * Wie `harmonizeItems`, aber null, wenn die Folge danach mehr als `maxItems` Elemente hätte – geprüft vor der Suche
 * (Mindestzahl der Akkorde) und bei „frei“ nach ihr.
 */
export function harmonizeWithin(
  items: TimelineItem[], meter: Meter, key: Key, from: number, to: number, opts: HarmonizeOptions, maxItems: number,
): HarmonizeResult | null {
  const setup = setupOf(items, meter, key, from, to, opts);
  const kept = items.length - setup.pieces.reduce((n, p) => n + p.to - p.from + 1, 0);
  const least = setup.pieces.reduce((n, p) => n + minHarmonyChords(p.units, opts.rhythm === "free"), 0);
  if (kept + least > maxItems) return null;
  const res = harmonizeSetup(setup, opts);
  return res.items.length > maxItems ? null : res;
}

interface Setup {
  items: TimelineItem[];
  /** Bereich (Element-Indizes, inklusive). */
  from: number;
  to: number;
  bars: Bar[];
  key: Key;
  keys: Key[];
  notes: AbsNote[];
  beatAt: (beat: number) => MelodyBeat;
  total: number;
  /** Teilstrecken zwischen festgenagelten Akkorden mit ihrem Raster. */
  pieces: { from: number; to: number; start: number; end: number; units: HarmonyUnit[] }[];
}

function setupOf(items: TimelineItem[], meter: Meter, key: Key, from: number, to: number, opts: HarmonizeOptions): Setup {
  const keepPinned = opts.keepPinned ?? true;
  const starts = startBeats(items);
  const keys = itemKeys(items, key);
  const bars = barMap(items, meter);
  const keyAt = (beat: number): Key => {
    let k = keys[0] ?? key;
    for (let i = 0; i < items.length && starts[i] <= beat + EPS; i++) k = keys[i];
    return k;
  };
  // Tonart- und Taktartwechsel: die neuen Elemente beginnen genau dort, so bleiben die Wechsel beim Ersetzen an ihrer Stelle
  const changeStarts = items.map((it, i) => (it.key || it.meter ? starts[i] : -1)).filter((s) => s > 0);
  const ranges: { from: number; to: number }[] = [];
  let p = from;
  for (let i = from; i <= to; i++) {
    if (keepPinned && items[i].chord?.pinned) {
      if (p < i) ranges.push({ from: p, to: i - 1 });
      p = i + 1;
    }
  }
  if (p <= to) ranges.push({ from: p, to });
  const pieces = ranges.map((r) => {
    const start = starts[r.from];
    const end = starts[r.to] + items[r.to].beats;
    return { ...r, start, end, units: harmonyUnits(bars, start, end, opts.rhythm, keyAt, changeStarts) };
  });
  return { items, from, to, bars, key, keys, notes: soundingMelody(items), beatAt: accentIn(bars), total: totalBeats(items), pieces };
}

function harmonizeSetup(setup: Setup, opts: HarmonizeOptions): HarmonizeResult {
  const { items, from, to, key, keys, notes, beatAt, total } = setup;
  const results = setup.pieces.map((piece) => {
    const input: HarmonizeInput = {
      notes, units: piece.units, beatAt, variant: opts.variant, free: opts.rhythm === "free",
      prev: chordBefore(items, keys, piece.from), next: chordAfter(items, keys, piece.to),
      atStart: piece.start < EPS, atEnd: piece.end > total - EPS || nothingAfter(items, piece.to), seed: opts.seed, avoid: opts.avoid, work: opts.work,
    };
    const h = opts.memo ? opts.memo.get(searchKey(input, piece, setup), () => harmonize(input)) : harmonize(input);
    return { piece, h };
  });
  const allChords: HarmonizedChord[] = [];
  /** Element-Index in der neuen Folge → angezeigter Akkord (Anzeige = Folge). */
  const shown = new Map<number, HarmonizedChord>();
  let out = items;
  let shift = 0;
  const spans: { from: number; to: number }[] = [];
  for (const { piece, h } of results) {
    const f = piece.from + shift;
    const chords = h.chords.map((c) => toSplit(c.chord) as Chord | null);
    out = replaceItems(out, f, piece.to + shift, chords, h.chords.map((c) => c.beats));
    const added = h.chords.length;
    spans.push({ from: f, to: f + added - 1 });
    h.chords.forEach((c, k) => shown.set(f + k, c));
    shift += added - (piece.to - piece.from + 1);
    allChords.push(...h.chords);
  }
  const newFrom = spans.length ? spans[0].from : from;
  const newTo = spans.length ? spans[spans.length - 1].to : from - 1;
  out = leadUnderMelody(out, newFrom, newTo, opts.style, key, opts.melodyAsTop);
  const fitted = fitOptionsUnderMelody(out, newFrom, newTo, opts.style, key, opts.melodyAsTop);
  for (const i of fitted.stripped) {
    const h = shown.get(i);
    if (h) {
      h.chord = { ...h.chord, extensions: [] };
      h.reason = { ...h.reason, options: [] };
    }
  }
  out = fitted.items;
  return { items: out, chords: allChords, from: newFrom, to: newTo, rangeFrom: from, rangeTo: to + shift };
}

/** Schlüssel des Zwischenspeichers: alle Eingaben der Suche einer Teilstrecke (s. `HarmonizeMemo`). */
function searchKey(input: HarmonizeInput, piece: Setup["pieces"][number], setup: Setup): string {
  const { notes } = setup;
  let lo = 0;
  while (lo < notes.length && notes[lo].start + notes[lo].beats <= piece.start + EPS) lo++;
  let hi = lo;
  while (hi < notes.length && notes[hi].start < piece.end - EPS) hi++;
  const around = notes.slice(Math.max(0, lo - 1), hi + 1).map((n) => [n.start, n.beats, n.pitch]);
  const bars = setup.bars.filter((b) => b.start < piece.end - EPS && b.start + b.length > piece.start + EPS)
    .map((b) => [b.start, b.length, b.meter.num, b.meter.den, b.meter.groups ?? null]);
  const ctx = (c: HarmonyContext | null | undefined) => c && [chordKey(c.chord), c.chord.bass ?? null, c.key.tonic, c.key.scale];
  return JSON.stringify([
    input.variant, !!input.free, input.seed ?? 0, input.atStart, input.atEnd, ctx(input.prev), ctx(input.next),
    piece.units.map((u) => [u.start, u.beats, u.key.tonic, u.key.scale, u.bar, u.boundary, !!u.hard]), bars, around,
    (input.avoid ?? []).map((sol) => sol.map((c) => [c.start, c.beats, chordKey(c.chord)])),
  ]);
}

/**
 * Ausschnitt [from, to] der Folge für eine Vorschau: die Elemente mit der Melodie, die dort klingt – auch eine aus
 * einem Element davor hineinklingende Note (sie beginnt am Anfang des Ausschnitts mit ihrer Restlänge, wie
 * `previewMelodyWindow`).
 */
export function previewSlice(items: TimelineItem[], from: number, to: number): TimelineItem[] {
  if (from < 0 || to < from || to >= items.length) return [];
  const starts = startBeats(items);
  const ws = starts[from];
  const we = starts[to] + items[to].beats;
  const notes = soundingMelody(items)
    .filter((n) => n.start < we - EPS && n.start + n.beats > ws + EPS)
    .map((n) => ({ ...n, start: Math.max(n.start, ws) - ws, beats: Math.min(n.start + n.beats, we) - Math.max(n.start, ws) }));
  const bare = items.slice(from, to + 1).map(({ melody: _melody, ...rest }) => rest);
  return notes.length ? distributeNotes(bare, notes) : bare;
}

/** Vorschau mit Vorlauf: Einträge, Taktart am ersten und Beginn der Wiedergabe in Beats (davor: Vorlauf). */
export interface PreviewWindow {
  items: TimelineItem[];
  meter: Meter;
  start: number;
}

/**
 * Vorschau [from, to] in der Taktlage der Folge (Vorschau = Ergebnis): `previewSlice` mit einem stummen Vorlauf davor –
 * die Elemente ab dem Anfang des Pattern-Abschnitts (Anfang der Folge, Taktartwechsel bzw. Takt nach einem verkürzten
 * Takt; wie `sectionBarIndices`) bis vor from als N.C. ohne Melodie und Pattern. Die Wiedergabe beginnt bei `start`
 * (= Anfang von from); Taktanfänge, Taktlängen und Pattern-Takte liegen dort wie in der Folge.
 */
export function previewWindow(items: TimelineItem[], startMeter: Meter, from: number, to: number): PreviewWindow {
  const slice = previewSlice(items, from, to);
  if (!slice.length) return { items: slice, meter: meterAt(items, startMeter, Math.max(0, from)), start: 0 };
  const lead = leadInBefore(items, startMeter, from);
  return { items: [...lead.items, ...slice], meter: lead.meter, start: lead.start };
}

/**
 * Stummer Vorlauf vor dem Element first (gemeinsam für `previewWindow` und `project.previewAtPlace`): die Elemente ab
 * dem Anfang seines Pattern-Abschnitts bis vor first als N.C. ohne Melodie und Pattern, die Taktart an dessen Anfang
 * und die Länge des Vorlaufs (`start`). Beginnt first selbst einen Abschnitt: leer, Taktart an first.
 */
export function leadInBefore(items: TimelineItem[], startMeter: Meter, first: number): PreviewWindow {
  if (first <= 0 || first >= items.length) return { items: [], meter: meterAt(items, startMeter, Math.max(0, Math.min(first, items.length - 1))), start: 0 };
  const starts = startBeats(items);
  const bars = barMap(items, startMeter);
  let b = 0;
  while (b + 1 < bars.length && bars[b + 1].start <= starts[first] + EPS) b++;
  while (b > 0 && metersEqual(bars[b - 1].meter, bars[b].meter) && !bars[b - 1].short) b--;
  const k = Math.max(0, starts.findIndex((s) => Math.abs(s - bars[b].start) < EPS));
  if (k >= first) return { items: [], meter: meterAt(items, startMeter, first), start: 0 };
  const lead = items.slice(k, first).map(({ melody: _m, patternId: _p, meter, ...rest }, j): TimelineItem => ({
    ...rest, chord: null, ...(j > 0 && meter ? { meter } : {}),
  }));
  return { items: lead, meter: meterAt(items, startMeter, k), start: starts[first] - starts[k] };
}

/**
 * Bereich ohne Auswahl: vom ersten bis zum letzten Element, über dem Melodie klingt; null ohne Melodie.
 */
export function melodySpan(items: readonly TimelineItem[]): { from: number; to: number } | null {
  const list = items as TimelineItem[];
  const notes = soundingMelody(list);
  if (!notes.length) return null;
  const starts = startBeats(list);
  const a = notes[0].start;
  const b = notes.reduce((e, n) => Math.max(e, n.start + n.beats), 0);
  let from = -1;
  let to = -1;
  items.forEach((it, i) => {
    if (starts[i] < b - EPS && starts[i] + it.beats > a + EPS) {
      if (from < 0) from = i;
      to = i;
    }
  });
  return from < 0 ? null : { from, to };
}

/** Tonart-Erkennung über der Melodie des Bereichs [from, to] (Betonung aus der Takt-Abbildung). */
export function detectRangeKey(items: readonly TimelineItem[], meter: Meter, from: number, to: number): KeyDetection {
  const list = items as TimelineItem[];
  const starts = startBeats(list);
  const s = starts[from] ?? 0;
  const e = to >= 0 && to < items.length ? starts[to] + items[to].beats : s;
  const beatAt = accentIn(barMap(list, meter));
  const notes = soundingMelody(list)
    .filter((n) => n.start < e - EPS && n.start + n.beats > s + EPS)
    .map((n) => ({ pitch: n.pitch, beats: Math.min(n.start + n.beats, e) - Math.max(n.start, s), accent: beatAt(Math.max(n.start, s)).accent }));
  return detectKey(notes);
}

/**
 * Bereich des Tonart-Hinweises: der Teil von [from, to] im Tonart-Abschnitt am Bereichsanfang (bis vor den nächsten
 * Wechsel) – erkannt und übernommen wird nur dort. `partial`: der Bereich deckt nur einen Teil des Abschnitts ab
 * (Übernehmen setzt einen Wechsel mit Rückkehr).
 */
export function keyHintRange(items: TimelineItem[], startKey: Key, from: number, to: number): { from: number; to: number; partial: boolean } {
  const sec = keySections(items, startKey).find((x) => from >= x.start && from < x.end);
  if (!sec) return { from, to, partial: true };
  const end = Math.min(to, sec.end - 1);
  return { from, to: end, partial: !(sec.start === from && end + 1 >= sec.end) };
}

/** Geltungsbereich beim Übernehmen des Tonart-Hinweises: ganzer Tonart-Abschnitt bzw. nur der Bereich. */
export type KeyHintScope = "section" | "range";

/**
 * „Klingt nach … – übernehmen?“: deckt der Bereich (im Abschnitt am Bereichsanfang, `keyHintRange`) den ganzen
 * Abschnitt der Tonart ab, wird der Abschnitt neu gedeutet; sonst ein Tonartwechsel am Bereich mit Rückkehr danach in
 * die Tonart, die dort vorher galt (wie der Modulations-Helfer). Die Melodie und die Akkorde klingen unverändert. scope
 * („gilt für“): „section“ deutet den ganzen Abschnitt am Bereichsanfang neu, auch wenn der Bereich kleiner ist; „range“
 * setzt Wechsel und Rückkehr; ohne Angabe wie oben.
 */
export function keyHintItems(items: TimelineItem[], startKey: Key, from: number, to: number, key: Key, scope?: KeyHintScope): KeyedItems {
  const norm = normalizeKey(key);
  const r = keyHintRange(items, startKey, from, to);
  if ((scope ?? (r.partial ? "range" : "section")) === "section") {
    const sec = keySections(items, startKey).find((x) => from >= x.start && from < x.end);
    return setKeyAt(items, startKey, sec?.start ?? from, norm);
  }
  if (!r.partial) return setKeyAt(items, startKey, from, norm);
  return normalizeKeys(markInsertedKey(items, from, r.to - from + 1, norm, keyAt(items, startKey, r.to + 1)), startKey);
}

/**
 * Alternativen für das Element index: Melodie-Passung und Übergang zu den Nachbarn. Mit Stil wie beim Ersetzen geführt:
 * Optionen, die nicht unter die Melodie passen, entfallen schon in der Liste (Anzeige = Ergebnis).
 */
export function alternativesAt(
  items: TimelineItem[], meter: Meter, key: Key, index: number, limit = 8, lead?: { style: LeadStyle | null; asTop?: boolean },
): HarmonyAlternative[] {
  const item = items[index];
  if (!item) return [];
  const starts = startBeats(items);
  const keys = itemKeys(items, key);
  const list = harmonyAlternatives({
    notes: soundingMelody(items), start: starts[index], beats: item.beats, key: keys[index],
    beatAt: accentIn(barMap(items, meter)), prev: chordBefore(items, keys, index), next: chordAfter(items, keys, index),
    current: item.chord, limit: lead?.style ? limit + 4 : limit,
  });
  if (!lead?.style) return list;
  const own = item.chord ? chordKey(item.chord) : null;
  const seen = new Set<string>();
  const out: HarmonyAlternative[] = [];
  for (const a of list) {
    let alt = a;
    if (a.reason.options.length) {
      const placed = replaceOneItem(items, key, index, a.chord, lead.style, lead.asTop)[index].chord;
      if (placed && placed.extensions.length < a.chord.extensions.length) {
        alt = { ...a, chord: { ...a.chord, extensions: [] }, reason: { ...a.reason, options: [] } };
      }
    }
    const id = chordKey(alt.chord);
    if (id === own || seen.has(id)) continue;
    seen.add(id);
    out.push(alt);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Ersetzt das Element index durch chord: Länge, Tonart-/Taktartwechsel und Noten bleiben; der neue Akkord wird unter
 * der Melodie geführt (Nachbarn als Fixpunkte).
 */
export function replaceOneItem(
  items: TimelineItem[], key: Key, index: number, chord: Chord, style: LeadStyle | null, melodyAsTop = false,
): TimelineItem[] {
  const item = items[index];
  if (!item) return items;
  const next = items.map((it, i) => (i === index ? { ...it, chord: toSplit({ ...chord, extensions: [...chord.extensions] }) } : it));
  return fitOptionsUnderMelody(leadUnderMelody(next, index, index, style, key, melodyAsTop), index, index, style, key, melodyAsTop).items;
}
