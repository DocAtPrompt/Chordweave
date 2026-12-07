import { QUALITIES, chordKey, chordNoteNames, type Chord, type Quality } from "./chords";
import { bassPc } from "./chordTones";
import { pairContext } from "./leadEngine";
import { STYLE_RULES, type LeadStyle } from "./leadStyles";
import { PC_NAMES, chroma, semitones } from "./notes";
import type { Key } from "./scales";

/**
 * Bass-Vorschläge: für nicht festgenagelte Akkorde mit Bass = Grundton eine Umkehrung, die die
 * Basslinie zwischen den Nachbarn glättet (ein Sprung wird zu Schritten). Nie automatisch übernommen.
 *
 * Kriterien:
 * - Bisher springt der Bass (mehr als ein Ganzton) zum oder vom Akkord; neu bewegt er sich zu beiden Nachbarn
 *   höchstens einen Ganzton weit und insgesamt nicht weiter als bisher.
 * - Sextakkord (Terz im Bass) frei – im klassischen Satz aber kein Leitton im Bass, der nicht aufwärts geht, außer im
 *   Durchgang (absteigende Basslinie wie C – G/H – a, [dlM] „Sextakkord“).
 * - Quartsextakkord (Quinte im Bass, Dreiklang) nur in den drei üblichen Formen ([dlM], „Quartsextakkord“):
 *   Durchgang (Bass stufenweise in einer Richtung), Wechselnote/Orgelpunkt (Bass bleibt liegen), Kadenz (I⁶₄ vor V auf
 *   demselben Basston). Jazz/Pop zusätzlich die Nachbarton-Linie (Bass geht einen Schritt hin und zurück, übliche
 *   Slash-Akkorde, [Sik]).
 * - Verminderter Dreiklang im klassischen Satz nur als Sextakkord (vii°6), nie mit der Quinte im Bass ([dlM]).
 * - Terzquartakkord (Quinte im Bass, Septakkord): Durchgang, Nachbarton, Orgelpunkt.
 * - Sekundakkord (Septime im Bass): nur, wenn der Bass danach stufenweise fällt (Septime löst sich abwärts auf); die
 *   Sexte von 6/m6 im Bass ergibt einen anderen Akkord (C6/A = Am7) und wird nicht vorgeschlagen.
 * - Leitton: mit Tonart je Akkord (keys, Store `chordKeys`) über die Dominantfunktion (`pairContext`).
 * - Erster und letzter Akkord bekommen keine Vorschläge (beide Nachbarn nötig); sus-Akkorde nicht (der Vorhalt im
 *   Bass ist keine übliche Form).
 */

/** Bewegung der Basslinie mit dem Vorschlag (Text in i18n). */
export type BassReason = "passing" | "neighbor" | "pedal" | "step" | "cadential" | "seventhDown";

export interface BassSuggestion {
  index: number;
  /** Vorgeschlagene Umkehrung (Akkordton im Bass: 1 = Terz, 2 = Quinte, 3 = Septime). */
  inversion: number;
  /** Basstöne Vorgänger, Akkord, Nachfolger bisher bzw. mit dem Vorschlag (Schreibweise der Akkorde). */
  before: [string, string, string];
  after: [string, string, string];
  reason: BassReason;
  /** Kontext-Schlüssel (Vorgänger, Akkord, Nachfolger) für gespeicherte Ablehnungen. */
  key: string;
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;
const SUS: Quality[] = ["sus2", "sus4", "7sus4"];

/** Kürzester Weg zwischen zwei Tonklassen mit Richtung (−5 … +6). */
function step(from: number, to: number): number {
  const d = pcOf(to - from);
  return d > 6 ? d - 12 : d;
}

function bassOf(c: Chord): number {
  return c.customNotes?.length ? pcOf(Math.min(...c.customNotes)) : bassPc(c);
}

/** Name des Basstons in der Schreibweise des Akkords. */
export function bassName(c: Chord): string {
  if (c.customNotes?.length) return PC_NAMES[bassOf(c)];
  if (c.bass) return c.bass;
  const core = QUALITIES[c.quality].intervals.length;
  return chordNoteNames({ ...c, extensions: [] })[Math.min(Math.max(c.inversion, 0), core - 1)];
}

function contextPart(c: Chord): string {
  return c.customNotes?.length ? `custom:${[...c.customNotes].sort((a, b) => a - b).join(",")}` : `${chordKey(c)}/${bassOf(c)}`;
}

/** Kontext-Schlüssel einer Ablehnung: ändert sich Vorgänger, Akkord oder Nachfolger (inkl. Bass), gilt sie nicht mehr. */
export function bassContextKey(prev: Chord, cur: Chord, next: Chord): string {
  return [prev, cur, next].map(contextPart).join(">");
}

function motion(t1: number, t2: number): BassReason {
  if (t1 === 0 && t2 === 0) return "pedal";
  if (t1 !== 0 && t2 !== 0 && Math.sign(t1) === Math.sign(t2)) return "passing";
  if (t1 !== 0 && t2 === -t1) return "neighbor";
  return "step";
}

export function suggestBass(
  chords: readonly Chord[], style: LeadStyle, rejected: ReadonlySet<string> = new Set(), keys?: readonly (Key | null | undefined)[],
): BassSuggestion[] {
  const rules = STYLE_RULES[style];
  const out: BassSuggestion[] = [];
  for (let i = 1; i + 1 < chords.length; i++) {
    const cur = chords[i];
    if (cur.pinned || cur.customNotes?.length || cur.bass || cur.inversion !== 0 || SUS.includes(cur.quality)) continue;
    const prev = chords[i - 1];
    const next = chords[i + 1];
    const key = bassContextKey(prev, cur, next);
    if (rejected.has(key)) continue;
    const root = chroma(cur.root);
    const p = bassOf(prev);
    const n = bassOf(next);
    const s1 = step(p, root);
    const s2 = step(root, n);
    if (Math.max(Math.abs(s1), Math.abs(s2)) <= 2) continue;
    const core = QUALITIES[cur.quality].intervals.map(semitones);
    const seventhChord = core.length > 3;
    const lt = pairContext(cur, next, rules, keys?.[i]).lt;
    const sixth = QUALITIES[cur.quality].intervals[3] === "6M";
    let best: { k: number; reason: BassReason; cost: number } | null = null;
    for (let k = 1; k < core.length; k++) {
      const c = (root + core[k]) % 12;
      const t1 = step(p, c);
      const t2 = step(c, n);
      if (Math.max(Math.abs(t1), Math.abs(t2)) > 2) continue;
      const cost = Math.abs(t1) + Math.abs(t2);
      if (cost > Math.abs(s1) + Math.abs(s2)) continue;
      const mv = motion(t1, t2);
      let reason: BassReason | null = null;
      if (k === 1) {
        const ltBass = style === "classical" && c === lt && mv !== "passing" && t2 !== 1;
        reason = ltBass ? null : mv;
      } else if (k === 2 && !seventhChord) {
        if (style === "classical" && cur.quality === "dim") continue;
        const nextCore = QUALITIES[next.quality].intervals.map(semitones);
        const cadential =
          mv !== "pedal" && t2 === 0 && pcOf(chroma(next.root) - root) === 7 && nextCore[1] === 4 && !next.customNotes?.length;
        if (cadential) reason = "cadential";
        else if (mv === "passing" || mv === "pedal" || (style === "jazzPop" && mv === "neighbor")) reason = mv;
      } else if (k === 2) {
        if (mv === "passing" || mv === "neighbor" || mv === "pedal") reason = mv;
      } else if (k === 3) {
        if (!sixth && (t2 === -1 || t2 === -2)) reason = "seventhDown";
      }
      if (reason && (!best || cost < best.cost)) best = { k, reason, cost };
    }
    if (!best) continue;
    const after: Chord = { ...cur, inversion: best.k };
    out.push({
      index: i,
      inversion: best.k,
      before: [bassName(prev), bassName(cur), bassName(next)],
      after: [bassName(prev), bassName(after), bassName(next)],
      reason: best.reason,
      key,
    });
  }
  return out;
}
