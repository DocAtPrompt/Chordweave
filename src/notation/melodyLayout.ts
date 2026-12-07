// Leadsheet „mit Melodie“, rein: ein Notensystem mit der Melodie, Akkordsymbole darüber. Takte, Zeilen,
// notierte Tonart und Taktangaben wie die anderen Leadsheet-Arten (`leadsheetLayout`); hier die Melodie je Takt als
// Noten und Pausen bis zur 16tel (mit Punktierung), Haltebögen über Takt- und Zählzeitgrenzen, Ganztaktpausen in
// leeren Takten, Schreibweise nach `melodySpelling` (Akkordton, Tonart, Fortschreitung) mit Vorzeichen bis zum
// Taktende.
import { startBeats, type TimelineItem } from "../store/progression";
import { displayChord, type Chord, type Key } from "../theory";
import type { Meter } from "../meter";
import { barRules, fits, leadsheetLayout, type BarRules, type LeadsheetLayout, type NoteDuration } from "./layout";
import { melodyNoteName, type SpellPlace } from "./melodySpelling";
import { MIDDLE_C, barAccidentals, namedStaffNote, type StaffNote } from "./staff";

/** Notenwerte der Melodie: die des Leadsheets und zusätzlich punktierte Achtel und 16tel. */
export type MelodyDuration = NoteDuration | "8d" | "16";

/** Melodienote (klingend, absolut in Beats) – wie die klingende Melodie der Folge (`soundingMelody`). */
export interface LeadNote {
  start: number;
  beats: number;
  pitch: number;
}

/** Ein Notenwert der Melodie in einem Takt. */
export interface MelodyPart {
  kind: "note" | "rest";
  duration: MelodyDuration | `${MelodyDuration}r`;
  /** Start im Takt (Viertel) und Länge. */
  startBeat: number;
  beats: number;
  /** Klingende Tonhöhe; null bei Pausen. */
  pitch: number | null;
  /** Notierte Note (bei Violinschlüssel mit unterlegter 8 eine Oktave höher), Vorzeichen relativ zur Vorzeichnung. */
  staff: StaffNote | null;
  /** Haltebogen zum nächsten Notenwert (auch in den nächsten Takt bzw. die nächste Zeile). */
  tieOut: boolean;
  /** Fortsetzung einer früher begonnenen Note (ohne Vorzeichen). */
  tiedIn: boolean;
  /** Akkord bzw. N.C., der hier beginnt (Symbol darüber, Stufe darunter); sonst null. */
  itemIndex: number | null;
  /**
   * Ganztaktpause (ganz leerer, nicht verkürzter Takt ohne Akkordwechsel in der Mitte): ganze Pause mittig im Takt
   * in jeder Taktart, ohne Punkt; `beats` = Taktlänge. Ein Akkordsymbol darüber (`itemIndex`) steht am Taktanfang
   * wie über einer Note auf Zählzeit 1 (`ui/vexflowLeadsheet.ts`).
   */
  measureRest?: true;
}

export interface MelodyLeadsheet extends LeadsheetLayout {
  /** Melodie je Takt (Index wie `bar.index`). */
  melody: MelodyPart[][];
  /** Violinschlüssel bzw. mit unterlegter 8, wenn die Melodie überwiegend unter dem mittleren C liegt. */
  clef: "treble" | "treble8vb";
}

/** Enthält die Folge eine Melodie? (Vorgabe der Leadsheet-Art.) */
export function hasMelody(items: readonly TimelineItem[]): boolean {
  return items.some((i) => !!i.melody?.length);
}

const EPS = 1e-9;
const onGrid = (x: number, g: number) => Math.abs(x / g - Math.round(x / g)) < 1e-6;
const VALUES = [6, 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25] as const;
const NOTE_OF: Record<(typeof VALUES)[number], MelodyDuration> = {
  6: "wd", 4: "w", 3: "hd", 2: "h", 1.5: "qd", 1: "q", 0.75: "8d", 0.5: "8", 0.25: "16",
};

/** Gruppe (Zählzeit) eines Werts im Takt: Anfang und Ende (x/4 je Viertel, x/8 nach Gruppierung). */
function groupAt(at: number, r: BarRules): [number, number] {
  if (!r.bounds) return [Math.floor(at + EPS), Math.floor(at + EPS) + 1];
  const b = r.bounds;
  let gi = 0;
  while (gi + 1 < b.length - 1 && b[gi + 1] <= at + EPS) gi++;
  return [b[gi], b[gi + 1]];
}

/**
 * Darf der Wert hier stehen? Werte ab der Viertel wie im Leadsheet (`fits`, auf dem Achtelraster); darunter nur
 * innerhalb einer Zählzeit (x/8: Gruppe), 16tel überall – so bleiben die Zählzeiten sichtbar (Balken je Zählzeit).
 */
function fitsMelody(value: number, at: number, r: BarRules): boolean {
  if (value === 0.25) return true;
  const [g0, g1] = groupAt(at, r);
  // Achtel und punktierte Achtel innerhalb der Zählzeit (auch 16tel–Achtel–16tel und 16tel–punktierte Achtel);
  // die punktierte Achtel am Anfang bzw. am Ende der Zählzeit
  if (value === 0.5) return at + value <= g1 + EPS;
  if (value === 0.75) return at + value <= g1 + EPS && (Math.abs(at - g0) < EPS || Math.abs(at + value - g1) < EPS);
  return onGrid(at, 0.5) && fits(value, at, r);
}

/** Zerlegt eine Länge im Takt in darstellbare Werte (größte zuerst). */
function splitValues(at: number, beats: number, r: BarRules): { at: number; value: number }[] {
  const out: { at: number; value: number }[] = [];
  let pos = at;
  let left = beats;
  while (left > EPS) {
    const value = VALUES.find((v) => v <= left + EPS && fitsMelody(v, pos, r)) ?? 0.25;
    out.push({ at: pos, value });
    pos += value;
    left -= value;
  }
  return out;
}

/** Überwiegend tief: mehr als die Hälfte der klingenden Dauer unter dem mittleren C. */
function lowMelody(notes: readonly LeadNote[]): boolean {
  let low = 0;
  let all = 0;
  for (const n of notes) {
    all += n.beats;
    if (n.pitch < MIDDLE_C) low += n.beats;
  }
  return all > 0 && low > all / 2;
}

interface Segment {
  from: number;
  to: number;
  note: LeadNote | null;
  itemIndex: number | null;
}

/**
 * Leadsheet mit Melodie: Takte und Zeilen wie `leadsheetLayout`; `notes` = klingende Melodie der Folge (absolut,
 * einstimmig, nach Beginn sortiert; der Aufrufer nimmt `soundingMelody`). Jeder Akkord- bzw. N.C.-Anfang beginnt
 * einen Notenwert (dort steht das Symbol; eine darüber klingende Note wird übergebunden). Hinter dem Ende der Folge
 * (Rest des letzten Takts) Pausen bzw. die ausklingende Note bis zum Taktende.
 */
export function melodyLeadsheetLayout(
  items: TimelineItem[], notes: readonly LeadNote[], meter: Meter, opts: { barsPerLine?: number; key?: Key } = {},
): MelodyLeadsheet {
  const base = leadsheetLayout(items, meter, opts);
  const low = lowMelody(notes);
  const shift = low ? 12 : 0;
  const bars = base.lines.flatMap((l) => l.bars);
  const starts = startBeats(items);
  /** Klingender Akkord an einer Position (Schreibweise chromatischer Melodietöne nach dem Akkord, z. B. G♯ über E7). */
  const chordAt = (beat: number): Chord | undefined => {
    let found: Chord | null = null;
    for (let i = 0; i < items.length && starts[i] <= beat + EPS; i++) found = items[i].chord;
    return found ? displayChord(found) : undefined;
  };
  /** Tonart (notiert, des Takts) und Akkord am Beginn einer Note. */
  const placeAt = (beat: number): SpellPlace => {
    const bar = bars.find((b) => beat < b.startBeat + b.length - EPS) ?? bars[bars.length - 1];
    return { key: bar.key, chord: chordAt(beat) };
  };
  // Schreibweise je Note (nicht je Notenwert: übergebundene Teile behalten sie, auch über Akkord- und Taktwechsel)
  const spelled = new Map<LeadNote, string>(notes.map((n, i) => {
    const next = notes[i + 1];
    return [n, melodyNoteName(n.pitch, placeAt(n.start), next && { pitch: next.pitch, ...placeAt(next.start) })];
  }));
  const melody: MelodyPart[][] = bars.map((bar, barNo) => {
    const lastBar = barNo === bars.length - 1;
    const S = bar.startBeat;
    const L = bar.length;
    const rules = barRules(bar.meter, L);
    const chordStarts = new Map<number, number>();
    for (const e of bar.events) if (e.kind === "chord" && e.start) chordStarts.set(Math.round(e.startBeat * 4) / 4, e.itemIndex);
    const inBar = notes.filter((n) => n.start < S + L - EPS && n.start + n.beats > S + EPS);
    const cuts = new Set<number>([0, L, ...chordStarts.keys()]);
    for (const n of inBar) {
      cuts.add(Math.max(0, n.start - S));
      cuts.add(Math.min(L, n.start + n.beats - S));
    }
    const points = [...cuts].map((x) => Math.round(x * 4) / 4).filter((x, i, a) => x >= 0 && x <= L && a.indexOf(x) === i).sort((a, b) => a - b);
    const segs: Segment[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      if (to - from < EPS) continue;
      const note = inBar.find((n) => n.start <= S + from + EPS && n.start + n.beats > S + from + EPS) ?? null;
      const itemIndex = chordStarts.get(from) ?? null;
      const prev = segs[segs.length - 1];
      // gleiche Note bzw. Pause ohne Akkordanfang dazwischen: ein Abschnitt
      if (prev && prev.note === note && itemIndex === null) prev.to = to;
      else segs.push({ from, to, note, itemIndex });
    }
    // ganz leerer Takt: Ganztaktpause (verkürzte Takte und Takte mit Akkordwechsel in der Mitte: Pausen in Werten)
    if (!bar.short && segs.length === 1 && !segs[0].note) {
      return [{
        kind: "rest", duration: "wr", startBeat: 0, beats: L, pitch: null, staff: null, tieOut: false, tiedIn: false,
        itemIndex: segs[0].itemIndex, measureRest: true,
      } satisfies MelodyPart];
    }
    const parts: MelodyPart[] = [];
    segs.forEach((seg, si) => {
      const values = splitValues(seg.from, seg.to - seg.from, rules);
      const next = segs[si + 1];
      // über das Taktende gehalten: Bogen in den nächsten Takt – im letzten Takt nicht (kein offener Bogen am Schluss)
      const continues = !!seg.note && (next ? next.note === seg.note : !lastBar && seg.note.start + seg.note.beats > S + L + EPS);
      values.forEach((v, k) => {
        const last = k === values.length - 1;
        if (!seg.note) {
          parts.push({
            kind: "rest", duration: `${NOTE_OF[v.value as (typeof VALUES)[number]]}r`, startBeat: v.at, beats: v.value,
            pitch: null, staff: null, tieOut: false, tiedIn: false, itemIndex: k === 0 ? seg.itemIndex : null,
          });
          return;
        }
        parts.push({
          kind: "note", duration: NOTE_OF[v.value as (typeof VALUES)[number]], startBeat: v.at, beats: v.value,
          pitch: seg.note.pitch, staff: namedStaffNote(seg.note.pitch + shift, spelled.get(seg.note)!),
          tieOut: !last || continues,
          tiedIn: k > 0 || seg.note.start < S + seg.from - EPS,
          itemIndex: k === 0 ? seg.itemIndex : null,
        });
      });
    });
    // Vorzeichen relativ zur Vorzeichnung der notierten Tonart, bis zum Taktende (übergebundene Teile ohne)
    const sounding = parts.filter((p) => p.kind === "note");
    const staffs = sounding.map((p) => ({ treble: [p.staff!], bass: [] }));
    const marked = barAccidentals(staffs, bar.key, sounding.map((p) => p.tiedIn));
    sounding.forEach((p, i) => (p.staff = marked[i].treble[0]));
    return parts;
  });
  return { ...base, melody, clef: low ? "treble8vb" : "treble" };
}
