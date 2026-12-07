// Melodie-Aufnahme im Rhythmus, rein: gespielte Töne → einstimmige Noten im Raster, Einsatz und Ende (Punch mit
// Auswahl, sonst offen bis Stopp). Zeiten der gespielten Töne in Beats relativ zum Einsatz (< 0 im Vorzähler); das
// Raster liegt absolut am echten Takt der Takt-Abbildung (relativ zum Einsatz verschob ein Einsatz mitten im Takt das
// ganze Raster).
import { pulses } from "../meter";
import type { AbsNote } from "../store/melody";
import type { Bar } from "../store/progression";
import { barsFrom } from "./barGrid";
import { STOP_TOLERANCE } from "./recorder";

/** Raster der Melodie-Aufnahme: 16tel (Vorgabe), Achtel, Zählzeit (½ Takt/Takt passen nicht für Melodien). */
export type MelodyGridChoice = "sixteenth" | "eighth" | "beat";

export const MELODY_GRIDS: readonly MelodyGridChoice[] = ["sixteenth", "eighth", "beat"];
export const DEFAULT_MELODY_GRID: MelodyGridChoice = "sixteenth";

/** Raster der Aufnahme: Wahl und Takt-Abbildung der Folge (beim Start festgehalten). */
export interface MelodyGrid {
  choice: MelodyGridChoice;
  bars: readonly Bar[];
}

const EPS = 1e-9;

/**
 * Rasterpunkte (absolute Beats, aufsteigend) von `from` bis `until`: je Takt der Abbildung ab seinem Anfang 16tel,
 * Achtel bzw. die Zählzeiten (x/4 jede Viertel, x/8 die Gruppenanfänge; nur die im – ggf. verkürzten – Takt
 * enthaltenen), über Taktartwechsel und hinter dem Ende der Folge in der zuletzt geltenden Taktart. Der Einsatz
 * `from` ist immer selbst ein Punkt (auch mitten zwischen zwei Rasterpunkten).
 */
export function melodyGridPoints(choice: MelodyGridChoice, bars: readonly Bar[], from: number, until: number): number[] {
  const out = [from];
  for (const bar of barsFrom(bars, from)) {
    if (bar.start > until + EPS) break;
    const offsets = choice === "beat"
      ? pulses(bar.meter).filter((p) => p < bar.length - EPS)
      : Array.from({ length: Math.ceil(bar.length / (choice === "eighth" ? 0.5 : 0.25) - EPS) }, (_, i) => i * (choice === "eighth" ? 0.5 : 0.25));
    for (const o of offsets) {
      const p = bar.start + o;
      if (p > from + EPS && p <= until + EPS) out.push(p);
    }
  }
  return out;
}

/** Index des größten Punkts ≤ x (−1, wenn keiner). */
function floorIndex(points: readonly number[], x: number): number {
  let lo = -1;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid] <= x + EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Nächster Punkt (bei Gleichstand der spätere; vor dem ersten der erste). */
function nearestOf(points: readonly number[], x: number): number {
  const i = floorIndex(points, x);
  if (i < 0) return points[0];
  if (i + 1 >= points.length) return points[i];
  return x - points[i] < points[i + 1] - x - EPS ? points[i] : points[i + 1];
}

/** Kleinster Punkt > x (hinter dem letzten: x). */
function nextOf(points: readonly number[], x: number): number {
  const i = floorIndex(points, x);
  return i + 1 < points.length ? points[i + 1] : x;
}

/** Kleinster Punkt ≥ x. */
function ceilOf(points: readonly number[], x: number): number {
  const i = floorIndex(points, x);
  return i >= 0 && points[i] >= x - EPS ? points[i] : nextOf(points, x);
}

/** Gespielter Ton (Beats relativ zum Einsatz); end = null: klingt noch. */
export interface RawNote {
  start: number;
  end: number | null;
  pitch: number;
  velocity: number;
}

/**
 * Mitschnitt einstimmig: jeder neue Ton beendet den klingenden. Werden mehrere Töne fast gleichzeitig gegriffen
 * (innerhalb `chordWindow` Beats nach dem Beginn des klingenden), zählt der oberste: ein tieferer wird ignoriert, ein
 * höherer ersetzt den klingenden (mit dessen Beginn). Loslassen beendet nur den klingenden Ton.
 */
export class MelodyTake {
  private readonly done: RawNote[] = [];
  private current: RawNote | null = null;

  constructor(private readonly chordWindow = 0.08) {}

  /** Klingende Tonhöhe (null: Stille). */
  get sounding(): number | null {
    return this.current?.pitch ?? null;
  }

  noteOn(beat: number, pitch: number, velocity: number): void {
    const cur = this.current;
    if (cur && beat - cur.start <= this.chordWindow) {
      // gleichzeitig gegriffen: der oberste Ton zählt
      if (pitch <= cur.pitch) return;
      this.current = { start: cur.start, end: null, pitch, velocity };
      return;
    }
    if (cur) this.done.push({ ...cur, end: beat });
    this.current = { start: beat, end: null, pitch, velocity };
  }

  noteOff(beat: number, pitch: number): void {
    const cur = this.current;
    if (!cur || cur.pitch !== pitch) return;
    this.done.push({ ...cur, end: beat });
    this.current = null;
  }

  /** Alle Töne bis jetzt; ein klingender endet bei `stopBeat`. */
  notes(stopBeat: number): RawNote[] {
    return this.current ? [...this.done, { ...this.current, end: Math.max(this.current.start, stopBeat) }] : [...this.done];
  }

  /** Töne bis jetzt, der klingende ohne Ende (Anzeige während der Aufnahme). */
  live(): RawNote[] {
    return this.current ? [...this.done, { ...this.current }] : [...this.done];
  }
}

/** Höchstzahl gemerkter Ereignisse beim Warten auf den DAW-Start (die jüngsten bleiben). */
export const MAX_WAITING = 256;

/**
 * Melodie-Töne, die während des Wartens auf den DAW-Start kommen: ohne gemeldetes Tempo meldet die Clock-Folge „start“
 * erst einige Ticks nach dem ersten – Töne bis dahin gingen sonst verloren. Gemerkt mit dem Zeitstempel der
 * MIDI-Nachricht; beim Start gehen sie mit der Laufzeit seit dem ersten Tick (`beatOf`, davor negativ) in den
 * Mitschnitt: vor dem ersten Tick beendete Töne entfallen dort, ein gehaltener zählt ab dem Einsatz.
 */
export class WaitingNotes {
  private events: { on: boolean; pitch: number; velocity: number; ms: number }[] = [];

  on(pitch: number, velocity: number, ms: number): void {
    this.push({ on: true, pitch, velocity, ms });
  }

  off(pitch: number, ms: number): void {
    this.push({ on: false, pitch, velocity: 0, ms });
  }

  private push(ev: { on: boolean; pitch: number; velocity: number; ms: number }): void {
    this.events.push(ev);
    if (this.events.length > MAX_WAITING) this.events.shift();
  }

  /** In den Mitschnitt übernehmen (nach Zeitstempel geordnet) und leeren; beatOf null = ohne Zeitbasis verwerfen. */
  replay(take: MelodyTake, beatOf: (ms: number) => number | null): void {
    const events = [...this.events].sort((a, b) => a.ms - b.ms);
    this.events = [];
    for (const ev of events) {
      const beat = beatOf(ev.ms);
      if (beat === null) continue;
      if (ev.on) take.noteOn(beat, ev.pitch, ev.velocity);
      else take.noteOff(beat, ev.pitch);
    }
  }

  clear(): void {
    this.events = [];
  }
}

/**
 * Einsatz und Ende der Aufnahme (absolute Beats der Folge); end = null: offen bis Stopp. `from` ist der Einsatz (Bezug
 * für Raster, Beats des Mitschnitts und Begleitung), `replaceFrom` der Beginn des Ersetzens – nur gesetzt, wenn er
 * hinter dem Einsatz liegt (Clock mit Vorlauf vor der Auswahl).
 */
export interface MelodyPunch {
  from: number;
  end: number | null;
  replaceFrom?: number;
}

/**
 * Einsatz und Ende: mit Auswahl [Anfang, Ende) der Auswahl; ohne Auswahl ab 0 offen bis Stopp. Mit Clock beginnt die
 * Aufnahme an der Song Position der DAW (`clockStart`); mit Auswahl wird nur in ihr ersetzt: startet die DAW davor,
 * läuft sie bis zum Auswahlanfang als Vorlauf mit (`replaceFrom`), startet sie darin, ersetzt die Aufnahme ab der Song
 * Position; am oder hinter dem Ende ist die Auswahl verpasst (`end` = `from`, `punchMissed`).
 */
export function melodyPunch(selection: { start: number; end: number } | null, clockStart?: number): MelodyPunch {
  if (clockStart === undefined) {
    const from = selection?.start ?? 0;
    return { from, end: selection && selection.end > from ? selection.end : null };
  }
  const from = Math.max(0, clockStart);
  if (!selection) return { from, end: null };
  if (from >= selection.end - EPS) return { from, end: from };
  return selection.start > from + EPS ? { from, end: selection.end, replaceFrom: selection.start } : { from, end: selection.end };
}

/** Beginn des Ersetzens: Auswahlanfang nach einem Vorlauf, sonst der Einsatz. */
export function punchStart(p: MelodyPunch): number {
  return p.replaceFrom ?? p.from;
}

/** Clock-Start am oder hinter dem Ende der Auswahl: nichts aufzunehmen. */
export function punchMissed(p: MelodyPunch): boolean {
  return p.end !== null && p.end <= p.from + EPS;
}

/** Ergebnis: Melodie des Zeitraums [start, end) (absolut), die `replaceMelody` ersetzt. */
export interface MelodyTakeResult {
  start: number;
  end: number;
  notes: AbsNote[];
}

/** Reserve hinter dem letzten Ton bzw. dem Stopp, bis zu der Rasterpunkte erzeugt werden (mehr als ein Takt). */
const GRID_REACH = 16;

/**
 * Mitschnitt → Noten im Raster (Raster am echten Takt, `melodyGridPoints`): Beginn und Ende auf den nächsten
 * Rasterpunkt, Länge mindestens bis zum nächsten Rasterpunkt; Töne, die schon im Vorzähler enden, entfallen, frühere
 * Einsätze zählen ab dem Einsatz. Ersetzt wird ab `punchStart` (nach einem Vorlauf mit Clock der Auswahlanfang: Töne,
 * die davor enden, entfallen, ein darüber gehaltener beginnt dort; die Rasterpunkte bleiben ab dem Einsatz). Ein Ton,
 * der im Raster vor dem Beginn des Ersetzens beginnt, zählt nur, wenn sein gerundetes Ende dahinter liegt (Vorlauf und
 * Vorzähler; ein Legato-Ton, der knapp dahinter endet, ergäbe sonst eine 16tel neben der ersten echten Note). Ersetzt
 * wird mit Punch-Ende genau bis dorthin, sonst bis zum Rasterpunkt nach dem Stopp (Toleranz wie bei der
 * Akkord-Aufnahme). Noten hinter dem Ende werden gekürzt bzw. entfallen. null, wenn der Zeitraum leer ist (Stopp im
 * Vorzähler bzw. – mit Auswahl – vor dem Beginn des Ersetzens; verpasste Auswahl).
 */
export function finishMelody(raw: readonly RawNote[], stopBeat: number, grid: MelodyGrid, punch: MelodyPunch): MelodyTakeResult | null {
  const from = punch.from;
  const replaceFrom = punchStart(punch);
  const lastRaw = raw.reduce((m, n) => Math.max(m, n.start, n.end ?? stopBeat), stopBeat);
  const points = melodyGridPoints(grid.choice, grid.bars, from, Math.max(from + lastRaw, punch.end ?? from) + GRID_REACH);
  // Stopp, bevor das Ersetzen beginnt (im Vorzähler bzw. Vorlauf): nichts aufgenommen.
  if (punch.end !== null && from + stopBeat - STOP_TOLERANCE <= replaceFrom + EPS) return null;
  const limit = punch.end !== null ? punch.end : ceilOf(points, Math.max(from, from + stopBeat - STOP_TOLERANCE));
  if (!(limit > replaceFrom + EPS)) return null;
  // Rasterpunkt vor dem Beginn des Ersetzens: im Vorlauf der echte, im Vorzähler einer im Abstand des ersten Schritts.
  let before = floorIndex(points, replaceFrom);
  if (before >= 0 && points[before] >= replaceFrom - EPS) before--;
  const prevPoint = before >= 0 ? points[before] : replaceFrom - (nextOf(points, replaceFrom) - replaceFrom);
  const notes: AbsNote[] = [];
  for (const n of raw) {
    const rawEnd = n.end ?? stopBeat;
    if (rawEnd <= replaceFrom - from) continue;
    // Beginnt der Ton im Raster vor dem Ersetzen (näher am Punkt davor), zählt er nur, wenn sein gerundetes Ende
    // dahinter liegt – sonst stünde neben der ersten echten Note eine 16tel am Anfang.
    const startsBefore = from + n.start < (prevPoint + replaceFrom) / 2 - EPS;
    if (startsBefore && nearestOf(points, from + rawEnd) <= replaceFrom + EPS) continue;
    const start = Math.max(replaceFrom, nearestOf(points, from + n.start));
    if (start >= limit - EPS) continue;
    const end = Math.min(limit, Math.max(nearestOf(points, from + rawEnd), nextOf(points, start)));
    notes.push({ start, beats: end - start, pitch: n.pitch, velocity: n.velocity });
  }
  return { start: replaceFrom, end: limit, notes };
}

/** Grenze des Ablaufs: mit Punch-Ende stoppt die Aufnahme selbst, sobald `beat` (relativ zum Einsatz) es erreicht. */
export function punchReached(punch: MelodyPunch, beat: number): boolean {
  return punch.end !== null && beat >= punch.end - punch.from - EPS;
}

/**
 * Begleitung der Melodie-Aufnahme mit Clock: Ziel der Nachregelung ist der Beat der Folge, auf dem gerade gespielte
 * Töne landen – Einsatz + Beats seit dem DAW-Start (monoton wie die Noten; Song Position bzw. Cycle der DAW während der
 * Aufnahme verschieben sie nicht). ended ab dem Ende der Begleitung.
 */
export function melodyClockTarget(range: { from: number; end: number }, elapsed: number): { position: number; ended: boolean } {
  const position = range.from + Math.max(0, elapsed);
  return { position, ended: position >= range.end - EPS };
}
