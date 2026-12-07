import type { Chord } from "../theory";
import { makePattern, makeSteps, type Pattern } from "../pattern/model";
import { STEP_BEATS, renderEvents } from "../pattern/render";
import type { ScheduledNote } from "../transport/events";
import { barIndexAt, type Bar, type TimelineItem } from "../store/progression";
import { barBeats, metersEqual, type Meter } from "../meter";

// Pattern-Schalter: Ein gehaltener Akkord-Trigger spielt das Standard-Pattern als Schleife. Reine Logik ohne Timer:
// Zeiten in Beats auf einer fortlaufenden Uhr des Aufrufers; `advance(to)` liefert die Noten eines Fensters
// (Vorlauf-Planung), `change`/`release` beenden offene Töne und nennen schon geplante, zurückzunehmende Ereignisse. Die
// Noten erzeugt dieselbe Render-Logik wie die Wiedergabe (pattern/render: Anker, Arpeggio, Strum, Raster, Swing,
// Humanize): Der Akkord wird als Timeline-Eintrag ab seinem Start gerendert, davor ein stummes Füllstück, damit die
// Schrittzählung (Takt-Position) am Ursprung beginnt. Taktart: ab dem Ursprung gleich lange Takte der beim Start
// festgelegten Taktart (an der Wiedergabe ausgerichtet: die der Timeline an der Startstelle, Ursprung = Anfang ihres
// Abschnitts; frei: die des Patterns). Ein späterer Taktartwechsel der Timeline während des Haltens wird nicht
// nachgeführt.

export interface PadPatternOptions {
  /** Tempo (für Strum und Humanize in ms); gilt je Segment ab dessen Beginn (siehe setBpm). */
  bpm: number;
  seed?: number;
  /** Blockakkorde als Strum (Gitarren-Sounds), wie RenderOptions.strumBlocks. */
  strumBlocks?: boolean;
}

/** Ergebnis von change/release: neue Note-Offs und schon gelieferte Ereignisse, die nicht mehr gelten. */
export interface PadChange {
  notes: ScheduledNote[];
  cancel: ScheduledNote[];
}

/**
 * Start eines Pattern-Triggers: bei laufender Wiedergabe bzw. Clock (`position` = Timeline-Position in Beats zum
 * Zeitpunkt `now`) auf dem nächsten 16tel, wobei die Schrittzählung zur Takt-Position passt (origin = Uhrzeit, an der
 * Schritt 0 läge); sonst sofort ab Schritt 1 (position null). Mit Takt-Abbildung der Timeline: origin = Anfang des
 * Taktart-Abschnitts an der Startstelle, meter = dessen Taktart.
 */
export function alignPadStart(
  now: number, position: number | null, bars?: readonly Bar[],
): { at: number; origin: number; meter?: Meter } {
  if (position === null) return { at: now, origin: now };
  const next = Math.ceil(position / STEP_BEATS - 1e-9) * STEP_BEATS;
  const at = now + (next - position);
  if (!bars?.length) return { at, origin: at - next };
  let i = barIndexAt(bars, next);
  while (i > 0 && metersEqual(bars[i - 1].meter, bars[i].meter) && !bars[i - 1].short) i--;
  return { at, origin: at - (next - bars[i].start), meter: bars[i].meter };
}

const SILENT_ID = "__pad-silent";
const SILENT: Pattern = { ...makePattern("stumm", { steps: makeSteps(16), anchor: false }), id: SILENT_ID };
/** Geplante Ereignisse bleiben so lange (Beats) vor dem Vorlauf-Ende für Rücknahmen gespeichert. */
const KEEP_BEATS = 8;
/**
 * Zeit-Toleranz (Beats): Ereignisse innerhalb EPS vor einem Zeitpunkt gelten als „ab dort“ (zurücknehmbar bzw. noch
 * offen). Die Warteschlange des Dienstes gibt sie deshalb erst danach aus (NoteQueue.take).
 */
export const PAD_EPS = 1e-9;
const EPS = PAD_EPS;

interface Segment {
  chord: Chord;
  velocity: number;
  /** Beginn (Uhrzeit in Beats). */
  from: number;
  /**
   * Tempo für Strum/Humanize (ms → Beats), beim Beginn eingefroren: Ein späteres Tempo würde schon geplante Noten
   * anders rendern (doppelte Note-Ons, Note-Offs ohne On).
   */
  bpm: number;
}

interface RenderedNote {
  midi: number;
  on: number;
  off: number;
  velocity: number;
}

interface PlannedNote {
  midi: number;
  on: number;
  velocity: number;
  /** Ende laut Rendering. */
  end: number;
  /** Geliefertes Note-Off (Zeit) oder null, solange offen. */
  off: number | null;
}

const byTime = (a: ScheduledNote, b: ScheduledNote) =>
  a.time - b.time || (a.type === b.type ? a.midi - b.midi : a.type === "off" ? -1 : 1);

export class PadPattern {
  private pattern: Pattern;
  /** Taktart der Pad-Uhr (beim Start festgelegt; Standard: die des Patterns). */
  private meter: Meter;
  private opts: PadPatternOptions;
  private origin = 0;
  private seg: Segment | null = null;
  private cursor = -Infinity;
  private planned: PlannedNote[] = [];
  /**
   * Gerenderte Noten des Segments bis `until` (Uhrzeit, exakt bis dorthin) und Index der nächsten zu liefernden.
   * Der Horizont wächst verdoppelnd: Die Rechenzeit pro advance bleibt bei langem Halten im Mittel konstant (ein
   * Nachziehen des Ursprungs um ganze Pattern-Längen ginge nicht exakt – Humanize und Arpeggio hängen am absoluten
   * Schritt bzw. am Anschlag seit Segmentbeginn).
   */
  private cache: { notes: RenderedNote[]; until: number; next: number } | null = null;

  constructor(pattern: Pattern, opts: PadPatternOptions) {
    this.pattern = pattern;
    this.meter = pattern.meter;
    this.opts = { ...opts };
  }

  /** Länge eines Pattern-Durchlaufs auf der Pad-Uhr (Pattern-Takte × Taktlänge der Pad-Taktart). */
  private cycle(): number {
    return this.pattern.bars * barBeats(this.meter);
  }

  get active(): boolean {
    return this.seg !== null;
  }

  /** Tempo für Strum/Humanize ändern: gilt ab dem nächsten Segment (Anschlag bzw. Legato-Wechsel). */
  setBpm(bpm: number): void {
    if (bpm > 0) this.opts = { ...this.opts, bpm };
  }

  /**
   * Akkord anschlagen: Schritt 0 liegt bei `origin` (Standard: sofort ab Schritt 1), Takte in `meter` (Standard: die
   * Taktart des Patterns). Läuft schon ein Akkord, Legato-Wechsel (origin und meter werden ignoriert).
   */
  start(chord: Chord, velocity: number, at: number, origin = at, meter: Meter = this.pattern.meter): PadChange {
    if (this.seg) return this.change(chord, velocity, at);
    this.meter = meter;
    // Ursprung nach dem Start: um ganze Pattern-Längen zurücklegen (gleiche Phase).
    const cycle = this.cycle();
    if (origin > at && cycle > 0) origin -= Math.ceil((origin - at) / cycle) * cycle;
    this.origin = origin;
    this.seg = { chord, velocity, from: at, bpm: this.opts.bpm };
    this.cursor = at;
    this.planned = [];
    this.cache = null;
    return { notes: [], cancel: [] };
  }

  /**
   * Legato-Wechsel: offene Töne enden bei `at`, der neue Akkord setzt an der laufenden Pattern-Position fort (der
   * Schritt, in dem `at` liegt, klingt sofort mit dem neuen Akkord, sofern er einen Anschlag bzw. Anker hat).
   */
  change(chord: Chord, velocity: number, at: number): PadChange {
    if (!this.seg) return this.start(chord, velocity, at);
    const out = this.cut(at);
    this.seg = { chord, velocity, from: at, bpm: this.opts.bpm };
    this.cursor = at;
    this.cache = null;
    return out;
  }

  /** Loslassen: Note-Off für alle bei `at` klingenden Töne; danach still. */
  release(at: number): PadChange {
    if (!this.seg) return { notes: [], cancel: [] };
    const out = this.cut(at);
    this.seg = null;
    this.planned = [];
    this.cache = null;
    return out;
  }

  /** Noten (On/Off getrennt, sortiert) im Fenster [bisheriges Ende, to). Offs gehören immer zu gelieferten Ons. */
  advance(to: number): ScheduledNote[] {
    const seg = this.seg;
    if (!seg || to <= this.cursor) return [];
    const from = this.cursor;
    const out: ScheduledNote[] = [];
    const cache = this.rendered(seg, to);
    const notes = cache.notes;
    while (cache.next < notes.length && notes[cache.next].on < to - EPS) {
      const n = notes[cache.next++];
      if (n.on < from - EPS) continue;
      out.push({ time: n.on, midi: n.midi, velocity: n.velocity, type: "on" });
      this.planned.push({ midi: n.midi, on: n.on, velocity: n.velocity, end: n.off, off: null });
    }
    for (const p of this.planned) {
      if (p.off === null && p.end >= from - EPS && p.end < to - EPS) {
        out.push({ time: p.end, midi: p.midi, velocity: 0, type: "off" });
        p.off = p.end;
      }
    }
    this.cursor = to;
    this.planned = this.planned.filter((p) => p.off === null || p.off >= to - KEEP_BEATS);
    return out.sort(byTime);
  }

  /**
   * Töne, die bei `at` (Ende des schon ausgegebenen Fensters) angeschlagen und noch nicht beendet sind: Ihr On liegt
   * vor `at`, ihr Off fehlt noch oder liegt ab `at` (noch in der Warteschlange). Nach einem allOff der Wiedergabe
   * (Stopp, Neustart, Clock-Sprung) schlägt der Dienst sie neu an – ihr Off folgt wie geplant. Mit `through` (Beat des
   * Neu-Anschlags) nur Töne, die auch danach noch klingen: Ein Ton, der vorher ohnehin endet, braucht keinen
   * Neu-Anschlag (dessen Off schnitte sonst den nächsten Schritt derselben Tonhöhe ab).
   */
  soundingAt(at: number, through = -Infinity): { midi: number; velocity: number }[] {
    if (!this.seg) return [];
    return this.planned
      .filter((p) => p.on < at - EPS && (p.off === null || p.off >= at - EPS) && (p.off ?? p.end) > through + EPS)
      .map((p) => ({ midi: p.midi, velocity: p.velocity }));
  }

  /** Beendet alles Geplante bei `at`: offene Töne → Off bei `at`; schon Geliefertes danach → zurücknehmen. */
  private cut(at: number): PadChange {
    const notes: ScheduledNote[] = [];
    const cancel: ScheduledNote[] = [];
    for (const p of this.planned) {
      if (p.on >= at - EPS) {
        cancel.push({ time: p.on, midi: p.midi, velocity: p.velocity, type: "on" });
        if (p.off !== null) cancel.push({ time: p.off, midi: p.midi, velocity: 0, type: "off" });
        continue;
      }
      if (p.off !== null && p.off <= at + EPS) continue;
      if (p.off !== null) cancel.push({ time: p.off, midi: p.midi, velocity: 0, type: "off" });
      notes.push({ time: at, midi: p.midi, velocity: 0, type: "off" });
    }
    this.planned = [];
    return { notes: notes.sort(byTime), cancel: cancel.sort(byTime) };
  }

  /** Gerenderte Noten des Segments, mindestens exakt bis `to` (Horizont verdoppelnd, siehe cache). */
  private rendered(seg: Segment, to: number): { notes: RenderedNote[]; until: number; next: number } {
    if (this.cache && to <= this.cache.until) return this.cache;
    const cycle = this.cycle();
    const until = to + Math.max(4 * cycle, to - seg.from);
    const notes = this.render(seg, until).sort((a, b) => a.on - b.on || a.midi - b.midi);
    // Schon gelieferte Ons überspringen (gleiches Rendering bis zum alten Horizont). Ihr Ende kann aber am künstlichen
    // Ende des alten Renderings gelegen haben (Liegend, lange Noten): offene Töne übernehmen das neue Ende
    // (Zuordnung Tonhöhe + Beginn, in Reihenfolge).
    let next = 0;
    const ends = new Map<string, number[]>();
    while (next < notes.length && notes[next].on < this.cursor - EPS) {
      const n = notes[next++];
      const key = `${n.midi}@${Math.round(n.on * 1e6)}`;
      const list = ends.get(key);
      if (list) list.push(n.off);
      else ends.set(key, [n.off]);
    }
    for (const p of this.planned) {
      if (p.off !== null) continue;
      const end = ends.get(`${p.midi}@${Math.round(p.on * 1e6)}`)?.shift();
      if (end !== undefined) p.end = end;
    }
    this.cache = { notes, until, next };
    return this.cache;
  }

  /** Noten des Segments bis über `to` hinaus (Uhrzeit), mit skalierter Velocity; exakt für Zeiten vor `to`. */
  private render(seg: Segment, to: number): RenderedNote[] {
    const rel = seg.from - this.origin;
    // Beginn auf dem Schritt, in dem der Akkord einsetzt: Legato klingt sofort, die Zählung läuft weiter.
    const start = Math.floor(rel / STEP_BEATS + EPS) * STEP_BEATS;
    const cycle = this.cycle();
    // Horizont weit genug hinter dem Fenster, damit Enden vor `to` nicht vom künstlichen Ende abhängen.
    const end = Math.max(to - this.origin, rel) + cycle + 1;
    const items: TimelineItem[] = [];
    if (start > 0) items.push({ id: "fill", chord: seg.chord, beats: start, patternId: SILENT_ID });
    items.push({ id: "pad", chord: seg.chord, beats: end - Math.max(0, start), patternId: this.pattern.id });
    const events = renderEvents(items, {
      patterns: [this.pattern, SILENT],
      defaultPatternId: this.pattern.id,
      bpm: seg.bpm,
      seed: this.opts.seed ?? 0,
      strumBlocks: this.opts.strumBlocks,
      meter: this.meter,
    });
    const out: RenderedNote[] = [];
    for (const e of events) {
      let on = this.origin + e.time;
      const off = on + e.duration;
      if (off <= seg.from + EPS) continue;
      if (on < seg.from) on = seg.from;
      out.push({ midi: e.midi, on, off, velocity: Math.min(1, Math.max(0.01, e.velocity * seg.velocity)) });
    }
    return out;
  }
}
