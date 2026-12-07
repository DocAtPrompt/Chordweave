import { barBeats, groupsOf, metersEqual, pulses as meterPulses, type Meter } from "../meter";
import { barMap, clampBeats, type TimelineItem } from "../store/progression";
import { keysEqual, type Key } from "../theory";

/**
 * Notenwerte in VexFlow-Schreibweise (Punktierung: „d“; der Punkt selbst muss in VexFlow angehängt werden):
 * punktierte Ganze, Ganze, punktierte Halbe, Halbe, punktierte Viertel, Viertel, Achtel.
 */
export type NoteDuration = "wd" | "w" | "hd" | "h" | "qd" | "q" | "8";
export type RestDuration = `${NoteDuration}r`;

/** Ein einzelner Notenwert innerhalb eines Ereignisses. */
export interface NotePart {
  duration: NoteDuration | RestDuration;
  /** Startschlag im Takt (0-basiert, in Vierteln). */
  startBeat: number;
  beats: number;
  /** Haltebogen zum nächsten Notenwert (im selben Ereignis oder zur Fortsetzung im nächsten Takt). */
  tie: boolean;
}

/** Akkord (bzw. sein Teil in diesem Takt) oder Pause. */
export interface BarEvent {
  kind: "chord" | "rest";
  /** Index in der übergebenen Akkordliste; −1 bei Pausen. */
  itemIndex: number;
  /** Beginnt der Akkord hier? Nur dann Symbol und Stufe zeigen. */
  start: boolean;
  /**
   * N.C.: Symbol „N.C.“ am Anfang, statt Schrägstrichen bzw. Voicings Pausen (`parts` sind Pausenwerte).
   * Zählt sonst wie ein Akkord (notierte Tonart, Wechsel-Marken).
   */
  nc?: true;
  /** Startschlag im Takt (0-basiert, in Vierteln). */
  startBeat: number;
  beats: number;
  parts: NotePart[];
}

export interface LeadsheetBar {
  /** Taktnummer (0-basiert, über alle Zeilen). */
  index: number;
  /** Startschlag des Takts in der Folge. */
  startBeat: number;
  /** Länge in Vierteln (verkürzte Takte kürzer als die Taktart; der letzte Takt ist voll und endet ggf. mit Pausen). */
  length: number;
  /** Geltende Taktart. */
  meter: Meter;
  /** Verkürzter Takt vor einem Taktartwechsel (eigene Taktangabe, siehe `barSig`). */
  short: boolean;
  /** Zählzeiten relativ zum Taktanfang (Gruppenanfänge; Balkung und Schrägstriche). */
  pulses: number[];
  /**
   * Taktangabe am Taktanfang: am ersten Takt, an jedem Wechsel und bei verkürzten Takten (danach wieder die geltende);
   * null, wenn sie gleich der des Vortakts ist.
   */
  timeSig: Meter | null;
  events: BarEvent[];
  /** Letzter Takt: Schlussstrich. */
  final: boolean;
  /**
   * Notierte Tonart (Vorzeichnung, Taktvorzeichen, Schreibweise der Voicings): die geltende Tonart des Akkords, der
   * auf Zählzeit 1 klingt. Ein Wechsel mitten im Takt wird so erst ab dem nächsten Takt notiert.
   */
  key: Key;
  /** Vorzeichenwechsel am Taktanfang: notierte Tonart des Vortakts; null ohne Wechsel (und im ersten Takt). */
  keyFrom: Key | null;
  /** Doppelstrich am Taktende: der nächste Takt wechselt die notierte Tonart. */
  doubleEnd: boolean;
}

export interface LeadsheetLine {
  bars: LeadsheetBar[];
}

export interface LeadsheetLayout {
  /** Anfangstaktart (ein Wechsel am ersten Akkord gilt als Anfangstaktart). */
  meter: Meter;
  /** Anzahl der Takte. */
  bars: number;
  lines: LeadsheetLine[];
  /** Geltende Tonart je Akkord (Index wie die Akkordliste): Stufe und Funktion wechseln genau am Akkord. */
  keys: Key[];
  /**
   * Tonartwechsel je Akkord (Hinweis „→ G Dur“ über dem Akkord): die neue Tonart, wenn mit diesem Akkord eine andere
   * Tonart beginnt; sonst null. Der erste Akkord trägt nie eine Marke (sein Wechsel gilt als Anfangstonart).
   */
  keyMarks: (Key | null)[];
}

const C_MAJOR: Key = { tonic: "C", scale: "major" };

/** Geltende Tonart und Wechsel-Marke je Akkord (Wechsel auf die schon geltende Tonart zählen nicht). */
export function chordKeys(items: readonly TimelineItem[], startKey: Key): { keys: Key[]; marks: (Key | null)[] } {
  let current = startKey;
  const keys: Key[] = [];
  const marks: (Key | null)[] = [];
  items.forEach((item, i) => {
    const changed = !!item.key && i > 0 && !keysEqual(item.key, current);
    if (item.key) current = item.key;
    keys.push(current);
    marks.push(changed ? current : null);
  });
  return { keys, marks };
}

/**
 * Eigene Taktart eines Takts: volle Takte = geltende Taktart; verkürzte nach ihrer Länge – Nenner der Taktart, bei
 * halben Vierteln in einer Viertel-Taktart Nenner 8 (2½ Viertel in 4/4 → 5/8; 1½ in 6/8 → 3/8). Zähler verkürzter
 * Takte liegen ggf. außerhalb der wählbaren Taktarten (1/4, 3/8 …).
 */
export function barSig(bar: Pick<LeadsheetBar, "meter" | "length" | "short">): Meter {
  if (!bar.short) return bar.meter;
  const num = (bar.length * bar.meter.den) / 4;
  return Number.isInteger(num) ? { num, den: bar.meter.den } : { num: bar.length * 2, den: 8 };
}

/**
 * Taktangaben je Takt: am ersten Takt und wo sich die eigene Taktart (`barSig`) gegenüber dem Vortakt ändert – also an
 * Wechseln und an verkürzten Takten samt Rückkehr; sonst null. Gemeinsam für Leadsheet und MIDI-Export.
 */
export function timeSigMarks(bars: readonly Pick<LeadsheetBar, "meter" | "length" | "short">[]): (Meter | null)[] {
  return bars.map((bar, i) => {
    const sig = barSig(bar);
    return i === 0 || !metersEqual(sig, barSig(bars[i - 1])) ? sig : null;
  });
}

const VALUES = [6, 4, 3, 2, 1.5, 1, 0.5] as const;
const NOTE_OF: Record<(typeof VALUES)[number], NoteDuration> = { 6: "wd", 4: "w", 3: "hd", 2: "h", 1.5: "qd", 1: "q", 0.5: "8" };

/** Regeln eines Takts für die Notenwerte: Taktart, Länge und (bei x/8) die Gruppengrenzen in Vierteln. */
export interface BarRules {
  meter: Meter;
  length: number;
  /**
   * x/8: Gruppengrenzen ab 0 bis Taktende; x/4: null. Verkürzte Takte: Gruppen der Taktart abgeschnitten – eine
   * angeschnittene letzte Gruppe aus einer Achtel zählt zur vorigen Zweiergruppe (3/8 aus 7/8 2+2+3 = eine Dreiergruppe,
   * 5/8 = 2+3), sonst bleibt sie eine eigene Gruppe.
   */
  bounds: number[] | null;
  /** Lauter Dreiergruppen (6/8, 9/8, 12/8): mehrgruppige Werte nur ab einer ungeraden Zählzeit (1, 3 …). */
  compound: boolean;
}

export function barRules(meter: Meter, length: number): BarRules {
  if (meter.den === 4) return { meter, length, bounds: null, compound: false };
  const groups = groupsOf(meter) ?? [meter.num];
  const bounds = [0];
  let t = 0;
  for (const g of groups) {
    t += g / 2;
    if (t >= length) break;
    bounds.push(t);
  }
  // Angeschnittene Achtel nach einer Zweiergruppe: mit ihr eine Dreiergruppe (sonst q~8 statt punktierter Viertel).
  const prev = bounds[bounds.length - 1];
  if (bounds.length > 1 && length - prev === 0.5 && prev - bounds[bounds.length - 2] === 1) bounds.pop();
  bounds.push(length);
  return { meter, length, bounds, compound: groups.every((g) => g === 3) };
}

/**
 * Darf ein Wert mit `value` Vierteln auf `at` (Viertel ab Taktanfang) stehen? Achtel immer.
 * x/4 – nur auf Schlägen; Ganze auf Schlag 1 einer Vierergruppe, punktierte Ganze nur als ganzer 6/4-Takt,
 * punktierte Halbe auf Schlag 1 (bzw. Dreiergruppen in Dreiertakten), Halbe und punktierte Viertel auf ungeraden
 * Schlägen – so verdeckt kein Wert die Taktmitte (2 Schläge ab Schlag 2 → Viertel + Viertel).
 * x/8 – innerhalb einer Gruppe nur Viertel (bzw. die punktierte Viertel als ganze Dreiergruppe); über Gruppen nur
 * ganze Gruppen ab einem Gruppenanfang, in 6/8, 9/8, 12/8 nur ab Zählzeit 1 bzw. 3 (nicht über die Taktmitte).
 */
export function fits(value: number, at: number, r: BarRules): boolean {
  if (value === 0.5) return true;
  if (!r.bounds) {
    if (!Number.isInteger(at)) return false;
    if (value === 6) return at === 0 && r.length === 6;
    if (value === 4) return at % 4 === 0;
    if (value === 3) return at === 0 || (r.length % 3 === 0 && at % 3 === 0);
    if (value === 2 || value === 1.5) return at % 2 === 0;
    return true;
  }
  const b = r.bounds;
  let gi = 0;
  while (gi + 1 < b.length - 1 && b[gi + 1] <= at) gi++;
  const end = at + value;
  if (end <= b[gi + 1]) return value === 1 || (value === 1.5 && at === b[gi] && end === b[gi + 1]);
  if (at !== b[gi] || !b.includes(end) || value < 2) return false;
  return !r.compound || gi % 2 === 0;
}

/** Zerlegt eine Länge im Takt in darstellbare Werte (größte zuerst), alle bis auf den letzten übergebunden. */
function split(at: number, beats: number, rules: BarRules, rest: boolean, tieOut: boolean): NotePart[] {
  const parts: NotePart[] = [];
  let pos = at;
  let left = beats;
  while (left > 0) {
    const value = VALUES.find((v) => v <= left && fits(v, pos, rules)) ?? 0.5;
    const note = NOTE_OF[value];
    parts.push({ duration: rest ? `${note}r` : note, startBeat: pos, beats: value, tie: !rest });
    pos += value;
    left -= value;
  }
  if (parts.length) parts[parts.length - 1].tie = !rest && tieOut;
  return parts;
}

/**
 * Leadsheet-Aufteilung: Zeilen (Standard 4 Takte) → Takte → Ereignisse. Takte aus der Takt-Abbildung (`barMap`):
 * `meter` = Anfangstaktart, Taktartwechsel an den Akkorden; jeder Wechselakkord beginnt einen Takt,
 * der Takt davor ist ggf. verkürzt. Ein Akkord über Taktgrenzen wird je Takt ein Ereignis (nur das erste mit `start`),
 * mit Haltebogen zum nächsten Takt; ein unvollständiger letzter Takt wird mit Pausen gefüllt. Längen werden wie in der
 * Timeline auf Vielfache von ½ Viertel geklemmt. Tonartwechsel: `opts.key` = Anfangstonart (Standard
 * C-Dur); je Takt die notierte Tonart, je Akkord die geltende Tonart und die Wechsel-Marke.
 */
export function leadsheetLayout(
  items: TimelineItem[], meter: Meter, opts: { barsPerLine?: number; key?: Key } = {},
): LeadsheetLayout {
  const barsPerLine = Math.max(1, opts.barsPerLine ?? 4);
  const startKey = opts.key ?? C_MAJOR;
  const { keys, marks } = chordKeys(items, startKey);
  const clamped = items.map((item) => {
    const beats = clampBeats(item.beats);
    return beats === item.beats ? item : { ...item, beats };
  });
  const map = barMap(clamped, meter);
  const startMeter = map[0]?.meter ?? meter;
  if (!items.length) return { meter: startMeter, bars: 0, lines: [], keys, keyMarks: marks };

  const bars: LeadsheetBar[] = map.map((b, index) => ({
    index, startBeat: b.start, length: b.length, meter: b.meter, short: b.short,
    pulses: b.pulses.map((p) => p - b.start), timeSig: null,
    events: [], final: false, key: startKey, keyFrom: null, doubleEnd: false,
  }));
  const rules = bars.map((b) => barRules(b.meter, b.length));
  let n = 0;
  let t = 0;
  clamped.forEach((item, itemIndex) => {
    let left = item.beats;
    let start = true;
    while (left > 0) {
      while (n + 1 < bars.length && bars[n].startBeat + bars[n].length <= t) n++;
      const bar = bars[n];
      const at = t - bar.startBeat;
      const beats = Math.min(left, bar.length - at);
      left -= beats;
      const nc = item.chord === null;
      const parts = split(at, beats, rules[n], nc, !nc && left > 0);
      bar.events.push({ kind: "chord", itemIndex, start, startBeat: at, beats, parts, ...(nc ? { nc: true as const } : {}) });
      start = false;
      t += beats;
    }
  });
  // Die Takt-Abbildung endet mit einem vollen Takt: der Rest des letzten Takts sind Pausen.
  const last = bars[bars.length - 1];
  const open = t - last.startBeat;
  if (open < last.length) {
    const beats = last.length - open;
    last.events.push({
      kind: "rest", itemIndex: -1, start: false, startBeat: open, beats, parts: split(open, beats, rules[bars.length - 1], true, false),
    });
  }
  last.final = true;
  bars.forEach((bar, i) => {
    // Notierte Tonart: die des Akkords auf Zählzeit 1 (jeder Takt beginnt mit einem Akkord bzw. seiner Fortsetzung).
    const first = bar.events[0];
    if (first?.kind === "chord") bar.key = keys[first.itemIndex];
    if (i > 0 && !keysEqual(bar.key, bars[i - 1].key)) {
      bar.keyFrom = bars[i - 1].key;
      bars[i - 1].doubleEnd = true;
    }
  });
  timeSigMarks(bars).forEach((sig, i) => (bars[i].timeSig = sig));
  const lines: LeadsheetLine[] = [];
  for (let i = 0; i < bars.length; i += barsPerLine) lines.push({ bars: bars.slice(i, i + barsPerLine) });
  return { meter: startMeter, bars: bars.length, lines, keys, keyMarks: marks };
}

/** Wechselt die Taktart irgendwo in der Folge (auch nur die Gruppierung)? Kopf des Leadsheets. */
export function hasMeterChanges(layout: LeadsheetLayout): boolean {
  return layout.lines.some((line) => line.bars.some((b) => !metersEqual(b.meter, layout.meter)));
}

/**
 * Taktangabe im Kopf des Leadsheets: die Anfangstaktart – ist der erste Takt verkürzt,
 * dessen eigene Angabe (`barSig`, wie am Anfang des Systems). `changes`:
 * wechselt die Taktart irgendwo (`hasMeterChanges`) bzw. nach einem verkürzten ersten Takt die Taktangabe.
 */
export function leadsheetHeadTime(layout: LeadsheetLayout): { meter: Meter; changes: boolean } {
  const all = layout.lines.flatMap((line) => line.bars);
  const first = all[0];
  if (!first?.short) return { meter: layout.meter, changes: hasMeterChanges(layout) };
  return { meter: barSig(first), changes: all.slice(1).some((b) => b.timeSig !== null) };
}

/** Eine Einheit im Schrägstrich-Modus bzw. im Text-Export („/“ je Zählzeit). */
export interface SlashUnit {
  /** Start im Takt (Viertel). */
  start: number;
  /** Länge: Viertel, punktierte Viertel oder Achtel. */
  beats: number;
  duration: "q" | "qd" | "8";
  /** Index der Zählzeit im Takt (Balkengruppe der Achtel). */
  group: number;
  /** Akkord, der hier beginnt (Symbol darüber); sonst null. */
  itemIndex: number | null;
  /** Nach dem Ende der Folge bzw. in einem N.C. (Pause statt Schrägstrich). */
  rest: boolean;
  /** Teil eines N.C. (Text-Export: „N.C.“ am Anfang, danach „/“). */
  nc?: true;
}

const UNIT_DURATION: Record<number, SlashUnit["duration"]> = { 1: "q", 1.5: "qd", 0.5: "8" };

/**
 * Schrägstriche je Zählzeit: x/4 Viertel, 6/8 9/8 12/8 punktierte Viertel, 5/8 7/8 je Achtel
 * (`eighths: false`: je Gruppe – für den Text-Export). Eine Zählzeit, in der ein Akkord bzw. die Pause am Ende
 * beginnt oder die ein verkürzter Takt anschneidet, wird in Achtel geteilt. Symbol am Akkordstart.
 */
export function slashUnits(bar: LeadsheetBar, opts: { eighths?: boolean } = {}): SlashUnit[] {
  const full = meterPulses(bar.meter);
  const additive = bar.meter.den === 8 && !(groupsOf(bar.meter) ?? []).every((g) => g === 3);
  const allEighths = additive && opts.eighths !== false;
  const boundaries = new Set(bar.events.map((e) => e.startBeat));
  const out: SlashUnit[] = [];
  bar.pulses.forEach((p, group) => {
    const end = bar.pulses[group + 1] ?? bar.length;
    const nominal = (full[group + 1] ?? barBeats(bar.meter)) - p;
    let inner = false;
    for (let x = p + 0.5; x < end; x += 0.5) if (boundaries.has(x)) inner = true;
    const step = allEighths || inner || end - p !== nominal || !UNIT_DURATION[end - p] ? 0.5 : end - p;
    for (let s = p; s < end; s += step) {
      const e = bar.events.find((x) => s >= x.startBeat && s < x.startBeat + x.beats);
      out.push({
        start: s, beats: step, duration: UNIT_DURATION[step], group,
        itemIndex: e && e.kind === "chord" && e.start && e.startBeat === s ? e.itemIndex : null,
        rest: !e || e.kind === "rest" || !!e.nc,
        ...(e?.nc ? { nc: true as const } : {}),
      });
    }
  });
  return out;
}
