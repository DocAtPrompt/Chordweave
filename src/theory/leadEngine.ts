import { MAX_OCTAVE, MIN_OCTAVE, QUALITIES, type Chord, type Quality } from "./chords";
import { bassPc, chordTones } from "./chordTones";
import { leadCandidates, realizeVoices, shapesOf, withFields, type MelodyLimit, type Shape, type Voiced } from "./leadCandidates";
import { STYLE_RULES, type LeadStyle, type StyleRules } from "./leadStyles";
import { chroma, semitones } from "./notes";
import { scalePcs, type Key } from "./scales";

/**
 * Regel-Engine der Stimmführung: Bewertung eines Akkordwechsels, Optimierung über die Folge
 * (kürzester Weg über die Kandidaten je Akkord, festgenagelte Akkorde als Fixpunkte) und Einzelschritt vom Vorgänger
 * (Einfügen, Live-Spiel). Der Bass (Tonklasse) bleibt immer, wie er ist – gewählt werden nur Lage und Anordnung der
 * Oberstimmen und die Oktave des Basses.
 */

/** Art eines Regelverstoßes (Text in i18n). */
export type ViolationKind =
  | "parallelFifths"
  | "parallelOctaves"
  | "antiParallel"
  | "hiddenParallel"
  | "overlap"
  | "leadingTone"
  | "doubledLeadingTone"
  | "seventh"
  | "guideTone"
  | "range";

export interface Violation {
  kind: ViolationKind;
  /** Akkord, an dem der Verstoß auftritt (bei Übergängen der Zielakkord). */
  index: number;
  /** Beteiligte Stimmen im Zielakkord: 0 = Bass, 1 … = Oberstimmen von unten. */
  voices?: number[];
}

/** Zusammenhang zweier aufeinanderfolgender Akkorde (unabhängig von der Lage). */
export interface PairContext {
  /** Leitton (Tonklasse) des ersten Akkords, wenn er als Dominante in den zweiten führt; sonst −1. */
  lt: number;
  /** Gewicht der Leittonregel: Septakkord bzw. verminderter Akkord 1, Dreiklang 0,7. */
  ltStrength: number;
  /**
   * Leitton in einer Mittelstimme darf abspringen (nur V–I in den vollständigen Grundakkord, [dlM]); im Trugschluss
   * und bei vii°–I muss er aufwärts.
   */
  ltFree: boolean;
  /** Septime (Tonklasse) des ersten Akkords, die sich abwärts auflösen kann; sonst −1. */
  seventh: number;
  /**
   * Leitton, der im ersten Akkord nicht verdoppelt werden darf: der Leitton der Dominante (`lt`) bzw. – mit Tonart –
   * der Leitton der Tonart in V und vii°, auch wenn kein Grundakkord folgt (Sequenzen, Halbschluss; [dlM]); sonst −1.
   */
  ltDouble: number;
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;

// Leitton: große Terz eines Dur-/Dominantakkords, dessen Grundton eine Quinte fällt (V–I) oder einen Ganzton steigt
// (Trugschluss V–vi); Grundton eines verminderten Akkords einen Halbton unter dem Folgegrundton (vii°–I) – [dlM].
const DOMINANT_QUALITIES: Quality[] = ["maj", "aug", "7", "7#5"];
const DIMINISHED_QUALITIES: Quality[] = ["dim", "dim7", "m7b5"];
const MAJOR_SEVENTHS: Quality[] = ["maj7", "mMaj7", "maj7#5"];

function tonePcs(c: Chord): Set<number> {
  const root = chroma(c.root);
  if (c.customNotes?.length) return new Set(c.customNotes.map(pcOf));
  return new Set(chordTones(c).map((t) => (root + t.rel) % 12));
}

/**
 * Hat der Dur-/Dominantakkord a vor einem Folgegrundton im Abstand step (Quintfall 5, Trugschluss Ganzton 2 bzw.
 * Halbton 1 aufwärts) Dominantfunktion? Mit Tonart (sonst gilt I–ii als V–vi): Quintfall, wenn a die V. Stufe ist, ein
 * Dominantseptakkord (V7/IV …) oder seine Terz leiterfremd ist (Zwischendominante, V/ii = A-Dur in C) – I–IV ist keine
 * Dominante; Trugschluss nur von der V. Stufe aus (I–ii, IV–V sind keine). Ohne Tonart: Quintfall immer (Dreiklang mit
 * Gewicht 0,7), Trugschluss nur beim Septakkord (V7–vi; ein Dreiklang I–ii ist davon nicht zu unterscheiden).
 */
function hasDominantFunction(a: Chord, step: number, seventhChord: boolean, key: Key | null | undefined): boolean {
  if (step !== 5 && step !== 2 && step !== 1) return false;
  if (!key) return step === 5 || seventhChord;
  const root = chroma(a.root);
  const isV = pcOf(root - chroma(key.tonic)) === 7;
  if (step !== 5) return isV;
  return isV || seventhChord || !scalePcs(key).has((root + 4) % 12);
}

/** Leitton der Tonart, wenn a ihn als V (große Terz) oder vii° (Grundton) enthält; sonst −1. */
function keyLeadingTone(a: Chord, key: Key | null | undefined): number {
  if (!key) return -1;
  const tonic = chroma(key.tonic);
  const lt = (tonic + 11) % 12;
  const root = chroma(a.root);
  const core = QUALITIES[a.quality].intervals.map(semitones);
  if (DOMINANT_QUALITIES.includes(a.quality) && core[1] === 4 && pcOf(root - tonic) === 7) return lt;
  if (DIMINISHED_QUALITIES.includes(a.quality) && root === lt) return lt;
  return -1;
}

/**
 * Leitton und Septime des ersten Akkords im Zusammenhang mit dem Folgeakkord (Dominantfunktion). key = Tonart am
 * ersten Akkord (Store: `chordKeys`); ohne Tonart aus dem Folgeakkord allein (s. `hasDominantFunction`).
 */
export function pairContext(a: Chord, b: Chord, rules: StyleRules, key?: Key | null): PairContext {
  const ra = chroma(a.root);
  const rb = chroma(b.root);
  const step = pcOf(rb - ra);
  const target = tonePcs(b);
  const core = QUALITIES[a.quality].intervals.map(semitones);
  let lt = -1;
  let ltStrength = 0;
  let ltFree = false;
  let diminished = false;
  if (DOMINANT_QUALITIES.includes(a.quality) && core[1] === 4 && hasDominantFunction(a, step, core.length > 3, key)) {
    lt = (ra + 4) % 12;
    ltStrength = core.length > 3 ? 1 : 0.7;
    ltFree = step === 5;
  } else if (DIMINISHED_QUALITIES.includes(a.quality) && step === 1) {
    lt = ra;
    ltStrength = 1;
    diminished = true;
  }
  if (lt >= 0 && !target.has((lt + 1) % 12)) lt = -1;
  let seventh = -1;
  const resolvable = (s: number) => target.has(pcOf(s - 1)) || target.has(pcOf(s - 2));
  if (core.length > 3 && QUALITIES[a.quality].intervals[3] !== "6M") {
    const s = (ra + core[3]) % 12;
    if (resolvable(s) && (rules.resolveMaj7 || !MAJOR_SEVENTHS.includes(a.quality))) seventh = s;
  } else if (diminished && lt >= 0 && a.quality === "dim" && bassPc(a) !== ra) {
    // vii°6 (verkürzter D7): die verminderte Quinte ist die Septime des Dominantseptakkords und löst sich
    // abwärts auf. Nicht in Grundstellung (Leitton im Bass): dort liegt die verdoppelte Terz im engen Satz eine Oktave
    // auseinander, und Quinte abwärts + Terz zum Grundton ergäbe Oktavparallelen ([dlM]: vii° fast nur als Sextakkord).
    const s = (ra + 6) % 12;
    if (resolvable(s)) seventh = s;
  }
  const ltDouble = lt >= 0 ? lt : keyLeadingTone(a, key);
  return { lt, ltStrength: lt >= 0 ? ltStrength : 0, ltFree: lt >= 0 && ltFree, seventh, ltDouble };
}

// Zuordnung der Oberstimmen: gleiche Zahl → der Reihe nach (in 1D minimal); sonst monotone Zuordnung der kleineren in
// die größere Menge, übrige Stimmen kosten den Abstand zum nächsten Ton des anderen Akkords (Teilen/Verschmelzen).
// Für die Laufzeit (viele Übergänge je Folge) ohne Speicheranforderung: Ergebnis in Modul-Puffern.
const MAX_VOICES = 32;
const MA = new Int32Array(MAX_VOICES);
const MB = new Int32Array(MAX_VOICES);
const DP = new Float64Array((MAX_VOICES + 1) * (MAX_VOICES + 1));
const SKIP = new Float64Array(MAX_VOICES);
let matchCost = 0;

function nearest(n: number, xs: readonly number[]): number {
  let d = Infinity;
  for (let i = 0; i < xs.length; i++) {
    const x = Math.abs(xs[i] - n);
    if (x < d) d = x;
  }
  return d;
}

/** Ordnet zu (MA/MB), gibt die Zahl der Paare zurück; Bewegung in matchCost. */
function matchInto(a: readonly number[], b: readonly number[]): number {
  if (a.length === b.length) {
    let cost = 0;
    for (let i = 0; i < a.length; i++) {
      cost += Math.abs(a[i] - b[i]);
      MA[i] = i;
      MB[i] = i;
    }
    matchCost = cost;
    return a.length;
  }
  const swap = a.length > b.length;
  const sm = swap ? b : a;
  const lg = swap ? a : b;
  const m = sm.length;
  const n = lg.length;
  const W = n + 1;
  for (let j = 0; j < n; j++) SKIP[j] = nearest(lg[j], sm);
  // DP[i·W + j]: die ersten i der kleineren Menge in die ersten j der größeren
  DP[0] = 0;
  for (let j = 1; j <= n; j++) DP[j] = DP[j - 1] + SKIP[j - 1];
  for (let i = 1; i <= m; i++) {
    DP[i * W + i - 1] = Infinity;
    for (let j = i; j <= n; j++) {
      const skipJ = DP[i * W + j - 1] + SKIP[j - 1];
      const take = DP[(i - 1) * W + j - 1] + Math.abs(sm[i - 1] - lg[j - 1]);
      DP[i * W + j] = skipJ < take ? skipJ : take;
    }
  }
  matchCost = DP[m * W + n];
  let i = m;
  let j = n;
  while (i > 0) {
    if (j > i && DP[i * W + j] === DP[i * W + j - 1] + SKIP[j - 1]) j--;
    else {
      (swap ? MB : MA)[i - 1] = i - 1;
      (swap ? MA : MB)[i - 1] = j - 1;
      i--;
      j--;
    }
  }
  return m;
}

/** Zuordnung der Oberstimmen zweier Akkorde (Indizes je Paar) und Bewegung in Halbtönen. */
export function matchVoices(a: readonly number[], b: readonly number[]): { ia: number[]; ib: number[]; cost: number } {
  const k = matchInto(a, b);
  return { ia: Array.from(MA.subarray(0, k)), ib: Array.from(MB.subarray(0, k)), cost: matchCost };
}

/** Bewegung der Oberstimmen eines Wechsels (Halbtöne, Stimmen einander zugeordnet). */
export function upperMovement(a: readonly number[], b: readonly number[]): number {
  matchInto(a, b);
  return matchCost;
}

const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);

// Art einer Stimmpaar-Bewegung: 0 keine, 1/2 offene Quint-/Oktavparallele, 3/4 Gegenbewegungs-Quinte/-Oktave
function pairKind(p0: number, q0: number, p1: number, q1: number): number {
  const before = pcOf(q0 - p0);
  if (before !== 0 && before !== 7) return 0;
  if (pcOf(q1 - p1) !== before) return 0;
  const dp = sign(p1 - p0);
  const dq = sign(q1 - q0);
  if (dp === 0 || dq === 0) return 0;
  if (dp === dq) return before === 7 ? 1 : 2;
  return before === 7 ? 3 : 4;
}

function report(out: Violation[] | undefined, kind: ViolationKind, index: number, weight: number, voices?: number[]): void {
  if (out && weight > 1) out.push(voices ? { kind, index, voices } : { kind, index });
}

// v0/v1: beteiligte Stimmen im Zielakkord (nur für den Bericht; keine Speicheranforderung im Normalfall)
function pairCost(kind: number, weight: number, anti: number, out: Violation[] | undefined, index: number, v0: number, v1: number): number {
  if (kind === 1 || kind === 2) {
    if (out) report(out, kind === 1 ? "parallelFifths" : "parallelOctaves", index, weight, [v0, v1]);
    return weight;
  }
  if ((kind === 3 || kind === 4) && anti) {
    if (out) report(out, "antiParallel", index, anti, [v0, v1]);
    return anti;
  }
  return 0;
}

/**
 * Kosten eines Wechsels a → b nach den Regeln des Stils (ohne die Einzelbewertung von b; alle Teilkosten ≥ 0). Mit
 * `out` werden die Verstöße (Gewicht > 1 im Stil) gesammelt; `index` = Stelle von b.
 */
export function transitionCost(a: Voiced, b: Voiced, ctx: PairContext, rules: StyleRules, out?: Violation[], index = 0): number {
  const w = rules.w;
  const k = matchInto(a.upper, b.upper);
  let cost = matchCost * w.move;
  const au = a.upper;
  const bu = b.upper;
  const aTop = au.length - 1;
  const bTop = bu.length - 1;

  // Bass: bis zur Quinte frei (Quartsprung aufwärts und Quintsprung abwärts gleichwertig – so kann der Bass die Oktave
  // wechseln, statt die Oberstimmen mitzuziehen), darüber je Halbton steigend, ab der Oktave praktisch hart
  const db = Math.abs(b.bass - a.bass);
  cost += db * w.bassMove + (db > 7 ? (db - 7) * w.bassLeap : 0) + (db >= 12 ? w.bassFar : 0);

  // gemeinsame Töne liegen lassen
  if (w.commonTone) {
    let missed = 0;
    for (let x = 0; x < a.upperPc.length; x++) {
      const pc = a.upperPc[x];
      if (a.upperPc.indexOf(pc) !== x || b.upperPc.indexOf(pc) < 0) continue;
      let held = false;
      for (let y = 0; y < k; y++) {
        if (au[MA[y]] === bu[MB[y]] && a.upperPc[MA[y]] === pc) {
          held = true;
          break;
        }
      }
      if (!held) missed++;
    }
    cost += missed * w.commonTone;
  }

  // Überschneidung benachbarter Stimmen (Bass als unterste)
  if (b.bass > au[0] || a.bass > bu[0]) {
    cost += w.overlap;
    if (out) report(out, "overlap", index, w.overlap, [0, 1]);
  }
  for (let y = 0; y + 1 < k; y++) {
    if (bu[MB[y]] > au[MA[y + 1]] || bu[MB[y + 1]] < au[MA[y]]) {
      cost += w.overlap;
      if (out) report(out, "overlap", index, w.overlap, [MB[y] + 1, MB[y + 1] + 1]);
    }
  }

  // Parallelen: Außenstimmen (Bass – Spitzenton, auch bei ungleicher Stimmenzahl), Bass – Mittelstimmen, Oberstimmen
  const outerA = au[aTop];
  const outerB = bu[bTop];
  cost += pairCost(pairKind(a.bass, outerA, b.bass, outerB), w.parallelOuter, w.antiParallelOuter, out, index, 0, bTop + 1);
  for (let y = 0; y < k; y++) {
    const ai = MA[y];
    const bi = MB[y];
    if (!(ai === aTop && bi === bTop)) {
      cost += pairCost(pairKind(a.bass, au[ai], b.bass, bu[bi]), w.parallelBassInner, w.antiParallel, out, index, 0, bi + 1);
    }
    if (!w.parallel && !w.antiParallel) continue;
    for (let z = y + 1; z < k; z++) {
      const bz = MB[z];
      cost += pairCost(pairKind(au[ai], au[MA[z]], bu[bi], bu[bz]), w.parallel, w.antiParallel, out, index, bi + 1, bz + 1);
    }
  }
  // verdeckte Quinte/Oktave in den Außenstimmen: gleiche Richtung in eine reine Quinte/Oktave, Sopran springt
  const dTop = outerB - outerA;
  const dBass = b.bass - a.bass;
  if (w.hidden && dTop !== 0 && sign(dTop) === sign(dBass) && Math.abs(dTop) > 2) {
    const after = pcOf(outerB - b.bass);
    if ((after === 0 || after === 7) && pcOf(outerA - a.bass) !== after) {
      cost += w.hidden;
      if (out) report(out, "hiddenParallel", index, w.hidden, [0, bTop + 1]);
    }
  }

  // Leitton aufwärts (nicht verdoppelt), Septime abwärts, Guide Tones stufenweise
  if (ctx.ltDouble >= 0 && w.doubledLeadingTone) {
    let count = pcOf(a.bass) === ctx.ltDouble ? 1 : 0;
    for (let x = 0; x < a.upperPc.length; x++) if (a.upperPc[x] === ctx.ltDouble) count++;
    if (count > 1) {
      cost += w.doubledLeadingTone;
      report(out, "doubledLeadingTone", index, w.doubledLeadingTone);
    }
  }
  // Leitton im Bass nicht zusätzlich im Sopran (G/B mit vollem Voicing, Jazz/Pop) – nur Kosten, kein Verstoß
  if (ctx.ltDouble >= 0 && w.leadingTopDoubled && pcOf(a.bass) === ctx.ltDouble && a.upperPc[aTop] === ctx.ltDouble) {
    cost += w.leadingTopDoubled;
  }
  for (let y = 0; y < k; y++) {
    const ai = MA[y];
    const bi = MB[y];
    const d = bu[bi] - au[ai];
    const pc = a.upperPc[ai];
    if (pc === ctx.lt) {
      // liegen bleiben darf er im Jazz, und überall als vorbereitete Septime des Folgeakkords ([dlM]: Septime vorbereiten)
      const ok =
        d === 1 ||
        (d === 0 && (rules.leadingMayHold || b.upperRole[bi] === "seventh")) ||
        (d === -1 && rules.leadingToSeventh && b.upperRole[bi] === "seventh");
      if (!ok) {
        const free = ai !== aTop && ctx.ltFree;
        const weight = w.leadingTone * ctx.ltStrength * (free ? w.leadingInner : 1);
        cost += weight;
        // frei abspringender Leitton in einer Mittelstimme (V–I, [dlM]) ist erlaubt: nur Kosten, kein Verstoß
        if (out && !free) report(out, "leadingTone", index, weight, [bi + 1]);
      }
    }
    if (pc === ctx.seventh) {
      if (d === 0) cost += w.seventhHeld;
      else if (d !== -1 && d !== -2) {
        cost += w.seventh;
        if (out) report(out, "seventh", index, w.seventh, [bi + 1]);
      }
    }
    if (w.guideTone && (d > 2 || d < -2)) {
      const role = a.upperRole[ai];
      if (role === "third" || role === "seventh") {
        cost += w.guideTone;
        if (out) report(out, "guideTone", index, w.guideTone, [bi + 1]);
      }
    }
  }

  // Spitzenton ohne Sprünge (vierstimmiger Satz: schwächer, s. `topLeapFourPart`)
  const leap = Math.abs(dTop);
  if (leap > 2) {
    const satz = rules.fourPart && b.chord.voicing === "close";
    cost += satz ? w.topLeapFourPart + (leap - 2) * w.topLeapStepFourPart : w.topLeap + (leap - 2) * w.topLeapStep;
  }
  return cost;
}

export interface LeadOptions {
  /** Bereich [from, to) der Folge; außerhalb bleibt alles, die Nachbarn zählen als Fixpunkte. */
  from?: number;
  to?: number;
  /** Festgenagelte Akkorde ebenfalls neu führen (Dialog „Neu führen“, Häkchen). */
  includePinned?: boolean;
  /** Geltende Tonart je Akkord (Index wie chords; Store: `chordKeys`) für die Dominantfunktion; ohne: aus dem Folgeakkord. */
  keys?: readonly (Key | null | undefined)[];
  /**
   * Vorgegebener Basston (MIDI) je Akkord (Index wie chords, undefined = frei; übernommener Bass-Vorschlag):
   * nur Kandidaten mit genau diesem Bass, auch für Fixpunkte (klingt ein Fixpunkt anders, gibt es keinen Weg).
   */
  basses?: readonly (number | undefined)[];
  /**
   * Melodie je Akkord (Index wie chords): Spitzenton unter dem tiefsten Melodieton bzw. als Melodieton
   * (`MelodyLimit`); nur für frei geführte Akkorde (Fixpunkte bleiben, wie sie sind).
   */
  melody?: readonly (MelodyLimit | undefined)[];
  /**
   * Arbeitsmaß (Laufzeit-Tests ohne Uhr): zählt Kandidaten und bewertete Wechsel hinzu – deterministisch, fängt
   * algorithmische Regressionen (Kandidatenzahl, Abbruch der Suche) ohne Uhr.
   */
  work?: LeadWork;
}

export interface LeadWork {
  candidates: number;
  transitions: number;
}

/** Ergebnis von `leadPath`: die Folge und die Kosten des Wegs (Einzelbewertungen und Wechsel ab dem Akkord vor from). */
export interface LeadPath {
  chords: Chord[];
  cost: number;
}

/**
 * Führt eine Folge neu (kürzester Weg über die Kandidaten, Viterbi): Akkorde mit eigenen Tönen, festgenagelte
 * (außer `includePinned`) und solche außerhalb des Bereichs bleiben unverändert und wirken als Fixpunkte.
 * Deterministisch (Gleichstand → erster Kandidat).
 */
export function leadSequence(chords: readonly Chord[], style: LeadStyle, opts: LeadOptions = {}): Chord[] {
  return leadPath(chords, style, opts)?.chords ?? [...chords];
}

/**
 * Wie `leadSequence`, mit den Kosten des Wegs (zum Vergleich verschiedener Vorgaben im selben Bereich); null, wenn die
 * Vorgaben (`basses`) keinen Weg zulassen. Ohne Vorgaben nie null.
 */
export function leadPath(chords: readonly Chord[], style: LeadStyle, opts: LeadOptions = {}): LeadPath | null {
  const rules = STYLE_RULES[style];
  const n = chords.length;
  const from = Math.max(0, Math.min(n, opts.from ?? 0));
  const to = Math.max(from, Math.min(n, opts.to ?? n));
  const out = [...chords];
  if (from === to) return { chords: out, cost: 0 };
  const lo = Math.max(0, from - 1);
  const hi = Math.min(n, to + 1);
  const cands: Voiced[][] = [];
  for (let i = lo; i < hi; i++) {
    const c = chords[i];
    const fixed = i < from || i >= to || (!!c.pinned && !opts.includePinned);
    const list = leadCandidates(c, style, fixed, opts.basses?.[i], fixed ? undefined : opts.melody?.[i]);
    if (!list.length) return null;
    cands.push(list);
    if (opts.work) opts.work.candidates += list.length;
  }
  let transitions = 0;
  let cost = cands[0].map((c) => c.unary);
  const back: Int32Array[] = [];
  for (let t = 1; t < cands.length; t++) {
    const ctx = pairContext(chords[lo + t - 1], chords[lo + t], rules, opts.keys?.[lo + t - 1]);
    const prev = cands[t - 1];
    const cur = cands[t];
    const next = new Array<number>(cur.length);
    const bp = new Int32Array(cur.length);
    // Vorgänger nach Kosten sortiert: da Übergangskosten ≥ 0, bricht die Suche ab, sobald die Vorgängerkosten allein
    // nicht mehr besser sind (gleiches Ergebnis, Gleichstand → kleinerer Index wie ohne Abbruch).
    const order = prev.map((_, j) => j).sort((x, y) => cost[x] - cost[y] || x - y);
    for (let k = 0; k < cur.length; k++) {
      let best = Infinity;
      let arg = 0;
      for (const j of order) {
        if (cost[j] > best) break;
        transitions++;
        const v = cost[j] + transitionCost(prev[j], cur[k], ctx, rules);
        if (v < best || (v === best && j < arg)) {
          best = v;
          arg = j;
        }
      }
      next[k] = best + cur[k].unary;
      bp[k] = arg;
    }
    back.push(bp);
    cost = next;
  }
  if (opts.work) opts.work.transitions += transitions;
  let arg = 0;
  for (let k = 1; k < cost.length; k++) if (cost[k] < cost[arg]) arg = k;
  const total = cost[arg];
  for (let t = cands.length - 1; t >= 0; t--) {
    const i = lo + t;
    if (i >= from && i < to) out[i] = cands[t][arg].chord;
    if (t > 0) arg = back[t - 1][arg];
  }
  return { chords: out, cost: total };
}

/**
 * Einzelschritt (Einfügen, Live-Spiel): der beste Kandidat nach dem Vorgänger; ohne Vorgänger die beste Einzellage.
 * Eigene Töne und Festgenageltes bleiben unverändert. key = Tonart am Vorgänger (Dominantfunktion).
 */
export function leadStep(prev: Chord | null, chord: Chord, style: LeadStyle, key?: Key | null): Chord {
  if (chord.customNotes?.length || chord.pinned) return chord;
  const rules = STYLE_RULES[style];
  const cands = leadCandidates(chord, style);
  if (!prev) return cands[0].chord;
  const pa = realizeVoices(prev, style);
  const ctx = pairContext(prev, chord, rules, key);
  let best = Infinity;
  let arg = 0;
  for (let k = 0; k < cands.length; k++) {
    const v = transitionCost(pa, cands[k], ctx, rules) + cands[k].unary;
    if (v < best) {
      best = v;
      arg = k;
    }
  }
  return cands[arg].chord;
}

/** Kennzahlen einer Folge. */
export interface LeadMetrics {
  /** Akkordwechsel. */
  changes: number;
  /** Ø Halbtonbewegung der Oberstimmen je Wechsel. */
  movement: number;
  /** Sprünge des Spitzentons um mehr als einen Ganzton. */
  topLeaps: number;
  violations: Violation[];
}

/**
 * Kennzahlen nach den Regeln des Stils; `voiced` ersetzt die Darstellung (z. B. alte Darstellung mit allen Tönen als
 * Oberstimmen für den Vergleich), keys = Tonart je Akkord (wie `LeadOptions.keys`).
 */
export function leadMetrics(
  chords: readonly Chord[], style: LeadStyle, voiced?: readonly Voiced[], keys?: readonly (Key | null | undefined)[],
): LeadMetrics {
  const rules = STYLE_RULES[style];
  const vs = voiced ?? chords.map((c) => realizeVoices(c, style));
  const violations: Violation[] = [];
  let move = 0;
  let topLeaps = 0;
  vs.forEach((v, i) => {
    if (v.rangeViolation > 0) violations.push({ kind: "range", index: i });
    if (i === 0) return;
    const a = vs[i - 1];
    transitionCost(a, v, pairContext(chords[i - 1], chords[i], rules, keys?.[i - 1]), rules, violations, i);
    move += upperMovement(a.upper, v.upper);
    if (Math.abs(v.upper[v.upper.length - 1] - a.upper[a.upper.length - 1]) > 2) topLeaps++;
  });
  const changes = Math.max(0, vs.length - 1);
  return { changes, movement: changes ? move / changes : 0, topLeaps, violations };
}

/**
 * Anordnung und Lage der Oberstimmen, die den Tönen target am nächsten liegen (Stimmen einander zugeordnet): für
 * eingespielte Akkorde (Oberstimmen wie gespielt) und für Handeingriffe an festgenagelten Akkorden
 * (Bass bzw. Spitzenton gewählt – die Lage bleibt). Ohne Bereichsgrenzen; nur Lagen, deren tiefster Ton
 * über `above` liegt (der Bass bleibt darunter), sofern es solche gibt. Spitzenton-Vorgabe wie in `leadCandidates`.
 * Gleichstand: kleinerer Abstand des Spitzentons, dann die Erzeugungsreihenfolge. `bassOctave` bleibt, wie es ist.
 * Mit `octave` nur Lagen dieser Oktave (sofern es welche gibt).
 */
export function arrangeNear(chord: Chord, style: LeadStyle, target: readonly number[], above = -Infinity, octave?: number): Chord {
  const rules = STYLE_RULES[style];
  const root = chroma(chord.root);
  type Raw = { shape: Shape; octave: number; upper: number[] };
  let raws: Raw[] = [];
  for (const shape of shapesOf(chord, rules)) {
    for (let octave = MIN_OCTAVE; octave <= MAX_OCTAVE; octave++) {
      const base = 12 * (octave + 1) + root;
      const upper = shape.offsets.map((s) => base + s);
      if (upper[0] < 0 || upper[upper.length - 1] > 127) continue;
      raws.push({ shape, octave, upper });
    }
  }
  if (chord.top !== undefined) {
    const topped = raws.filter((r) => pcOf(r.upper[r.upper.length - 1] - root) === chord.top);
    if (topped.length) raws = topped;
  }
  const over = raws.filter((r) => r.upper[0] > above);
  if (over.length) raws = over;
  // gewählte Lage (Lage-Regler an einem eingespielten Akkord): nur Anordnungen in dieser Oktave, sofern es solche gibt
  const inOctave = octave === undefined ? [] : raws.filter((r) => r.octave === octave);
  if (inOctave.length) raws = inOctave;
  if (!raws.length || !target.length) return chord;
  const top = target[target.length - 1];
  let best = raws[0];
  let bestCost = Infinity;
  let bestTop = Infinity;
  for (const r of raws) {
    const cost = upperMovement(target, r.upper);
    const dt = Math.abs(r.upper[r.upper.length - 1] - top);
    if (cost < bestCost || (cost === bestCost && dt < bestTop)) {
      best = r;
      bestCost = cost;
      bestTop = dt;
    }
  }
  const out = withFields(chord, best.shape, best.octave, chord.bassOctave ?? 0);
  if (chord.bassOctave === undefined) delete out.bassOctave;
  return out;
}
