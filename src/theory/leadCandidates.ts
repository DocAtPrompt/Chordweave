import { MAX_OCTAVE, MIN_OCTAVE, QUALITIES, type Chord } from "./chords";
import { bassPc, roleOf, type ToneRole } from "./chordTones";
import { fourPartShapes } from "./fourPart";
import { STYLE_RULES, type LeadStyle, type StyleRules } from "./leadStyles";
import { chroma, semitones } from "./notes";
import { BASS_MIN, rotationCount, upperVoices, voiceChord } from "./voicing";

/** Ein klingender Akkord für die Stimmführung: Bass, Oberstimmen (aufsteigend) und ihre Funktionen. */
export interface Voiced {
  chord: Chord;
  bass: number;
  upper: number[];
  upperPc: number[];
  upperRole: (ToneRole | null)[];
  bassRole: ToneRole | null;
  /** Bewertung des Akkords allein (Bereich, Lage-Mitte, Verdopplung). */
  unary: number;
  /** Halbtöne außerhalb des Bereichs der Oberstimmen (0 = im Bereich). */
  rangeViolation: number;
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;

function voiced(chord: Chord, bass: number, upper: number[], unary: number, rangeViolation: number): Voiced {
  const root = chroma(chord.root);
  return {
    chord,
    bass,
    upper,
    upperPc: upper.map(pcOf),
    upperRole: upper.map((n) => roleOf(chord, n - root)),
    bassRole: roleOf(chord, bass - root),
    unary,
    rangeViolation,
  };
}

/**
 * Halbtöne der Oberstimmen außerhalb des Bereichs. „Weit“ hat in der neuen Darstellung keinen tiefen Grundton mehr in
 * den Oberstimmen (er ist die Bass-Stimme) und braucht deshalb keine Toleranz nach unten.
 */
export function rangeViolation(_chord: Chord, upper: readonly number[], rules: StyleRules): number {
  let v = 0;
  for (const n of upper) v += Math.max(0, rules.upper.low - n) + Math.max(0, n - rules.upper.high);
  return v;
}

/**
 * Akkord, wie er klingt (ohne Neuwahl): neue Darstellung = Bass + Oberstimmen; alte Darstellung und eigene Töne =
 * tiefster Ton als Bass, der Rest als Oberstimmen.
 */
export function realizeVoices(chord: Chord, style: LeadStyle = "jazzPop"): Voiced {
  const notes = voiceChord(chord);
  const upper = notes.length > 1 ? notes.slice(1) : [notes[0]];
  return voiced(chord, notes[0], upper, 0, rangeViolation(chord, upper, STYLE_RULES[style]));
}

export interface Shape {
  /** Felder des Ergebnisses: Anordnung bzw. vierstimmiger Satz. */
  rotation?: number;
  upper?: number[];
  /** Halbtonabstände zum Grundton in Oktave −1 (also zu chroma(root)). */
  offsets: number[];
  penalty: number;
}

export function shapesOf(chord: Chord, rules: StyleRules): Shape[] {
  if (rules.fourPart && chord.voicing === "close") {
    const w = rules.w;
    const minorThird = QUALITIES[chord.quality].minorThird;
    const shapes = fourPartShapes(chord).map((s) => {
      let penalty = 0;
      if (s.counts.third >= 2) penalty += minorThird ? w.doubledMinorThird : w.doubledMajorThird;
      // Quintverdopplung ist im Quartsextakkord die Regel ([dlM]: Bass verdoppeln)
      if (s.counts.fifth >= 2 && roleOf(chord, bassPc(chord) - chroma(chord.root)) !== "fifth") penalty += w.doubledFifth;
      // verminderter Dreiklang: die verminderte Quinte (Septime des verkürzten D7) wird wie eine Septime nie verdoppelt,
      // verdoppelt wird die Terz ([dlM]); sonst müsste eine der beiden Quinten aufwärts
      if (chord.quality === "dim" && s.counts.fifth >= 2) penalty += w.seventh;
      if (s.fifthOmitted) penalty += w.fifthOmitted;
      if (s.counts.root >= 3) penalty += w.tripledRoot;
      if (s.counts.root === 0) penalty += w.rootMissing;
      return { upper: s.offsets, offsets: s.offsets, penalty };
    });
    if (shapes.length) return shapes;
  }
  const root = chroma(chord.root);
  const out: Shape[] = [];
  const seen = new Set<string>();
  for (let r = 0; r < rotationCount(chord); r++) {
    const notes = upperVoices({ ...chord, split: true, upper: undefined, rotation: r, octave: -1 });
    const offsets = notes.map((n) => n - root);
    const id = offsets.join(",");
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ rotation: r, offsets, penalty: 0 });
  }
  return out;
}

export function withFields(chord: Chord, shape: Shape, octave: number, bassOctave: number): Chord {
  const { rotation: _r, upper: _u, bassOctave: _b, ...rest } = chord;
  const out: Chord = { ...rest, split: true, octave, bassOctave };
  if (shape.upper) out.upper = [...shape.upper];
  else if (shape.rotation) out.rotation = shape.rotation;
  return out;
}

/**
 * Halbtöne über bzw. unter der Lage-Mitte ohne quadratische Drift-Strafe (`driftFar`). Unten
 * enger: sonst begann die Führung eines langen Quintfalls tief, um danach billig zu steigen; oben weiter, weil der
 * Satz (Klassisch) oft über der Mitte liegt (Sopran bis G5).
 */
export const DRIFT_FREE = 5;
export const DRIFT_FREE_LOW = 4;

/**
 * Melodie über dem Akkord: `ceiling` = tiefster Melodieton, der während des Akkords klingt (der
 * Spitzenton liegt darunter), `top` = Melodieton als Spitzenton („Melodie als Spitzenton“, genau diese Tonhöhe).
 */
export interface MelodyLimit {
  ceiling?: number;
  top?: number;
}

/**
 * Tiefste Oberstimme, wenn der Akkord nur so unter die Melodie passt: bis C3 klingt ein enger
 * Akkord unter einer tiefen Melodie noch durchsichtig; darunter würde er dumpf – dann gilt die Regel nicht.
 */
export const MELODY_FLOOR = 48;

/**
 * Lagen unter der Melodie als Stufen in der Reihenfolge, in der sie gelten: mit
 * `top` die Lagen mit genau diesem Spitzenton, deren tiefste Oberstimme nicht unter `MELODY_FLOOR` liegt; sonst (bzw. wenn
 * es keine gibt) die Lagen mit Spitzenton unter `ceiling` und tiefster Oberstimme ab `MELODY_FLOOR` – zuerst die ohne
 * Spitzenton einen Halbton unter dem tiefsten Melodieton (C♯ unter D reibt hörbar; als bloßer Kostenzuschlag blieb er
 * in ≈ 6 % der Akkorde, obwohl eine andere Lage passte), dann alle. Innerhalb einer Stufe entscheiden die Kosten (Bereich
 * des Stils über `w.range`, Bewegung und Lage über die Übergänge) – kein Vorfilter nach dem Bereich, der die Lage springen
 * ließe. Ohne Stufe (keine Lage passt darunter) gilt die Regel für den Akkord nicht. Preis: liegt die andere Lage nur mit
 * einem Bass unter dem Bereich des Stils (Fmaj7 unter F4 in Klassisch: ohne E4 oben nur über F1), springt der Bass danach
 * gelegentlich über die Oktave zurück.
 */
function underMelody<T extends { upper: number[] }>(raws: T[], limit: MelodyLimit): T[][] {
  const top = (r: T) => r.upper[r.upper.length - 1];
  const tiers: T[][] = [];
  if (limit.top !== undefined) {
    const exact = raws.filter((r) => top(r) === limit.top && r.upper[0] >= MELODY_FLOOR);
    if (exact.length) tiers.push(exact);
  }
  const ceiling = limit.ceiling ?? limit.top;
  if (ceiling === undefined) return tiers;
  const under = raws.filter((r) => top(r) < ceiling && r.upper[0] >= MELODY_FLOOR);
  const clean = under.filter((r) => top(r) !== ceiling - 1);
  if (clean.length) tiers.push(clean);
  if (under.length > clean.length) tiers.push(under);
  return tiers;
}

/** Größte Zahl der Kandidaten je Akkord (die besten nach Einzelbewertung); begrenzt die Laufzeit der Folge. */
export const MAX_CANDIDATES = 40;

/**
 * Kandidaten eines Akkords: Bass fest (Tonklasse), Oberstimmen in jeder Anordnung × Lage, vierstimmige Sätze bei
 * Klassisch + Eng. Nur die Lagen mit der geringsten Bereichsverletzung (praktisch harter Bereich), Spitzenton-Vorgabe
 * als Filter (ist sie nicht erreichbar, gilt sie nicht). Eigene Töne und Festgenageltes: nur der Akkord selbst.
 * Mit bass nur Kandidaten mit genau diesem Basston (MIDI; übernommener Bass-Vorschlag) – gibt es keinen,
 * ist die Liste leer.
 */
export function leadCandidates(chord: Chord, style: LeadStyle, fixed = false, bass?: number, limit?: MelodyLimit): Voiced[] {
  const rules = STYLE_RULES[style];
  if (fixed || chord.customNotes?.length) {
    const own = realizeVoices(chord, style);
    return bass === undefined || own.bass === bass ? [own] : [];
  }
  const root = chroma(chord.root);
  const bpc = bassPc(chord);
  type Raw = { shape: Shape; octave: number; upper: number[]; v: number };
  let raws: Raw[] = [];
  for (const shape of shapesOf(chord, rules)) {
    for (let octave = MIN_OCTAVE; octave <= MAX_OCTAVE; octave++) {
      const base = 12 * (octave + 1) + root;
      const upper = shape.offsets.map((s) => base + s);
      if (upper[0] - 12 < 0 || upper[upper.length - 1] > 127) continue;
      raws.push({ shape, octave, upper, v: rangeViolation(chord, upper, rules) });
    }
  }
  if (chord.top !== undefined) {
    const topped = raws.filter((r) => pcOf(r.upper[r.upper.length - 1] - root) === chord.top);
    if (topped.length) raws = topped;
  }
  // unter der Melodie: die erste Stufe zulässiger Lagen mit einem Kandidaten (mit vorgegebenem Bass – übernommener
  // Bass-Vorschlag – kann eine Stufe leer bleiben), der Bereich zählt über die Kosten; sonst (keine Lage passt unter die
  // Melodie) nur die mit der geringsten Bereichsverletzung wie ohne Melodie
  let out: Voiced[] = [];
  for (const tier of limit ? underMelody(raws, limit) : []) {
    out = voicedRaws(chord, rules, bpc, tier, true, bass);
    if (out.length) break;
  }
  if (!out.length) out = voicedRaws(chord, rules, bpc, raws, false, bass);
  if (!out.length) return bass === undefined ? [realizeVoices(chord, style)] : [];
  // stabil sortiert: gleiche Bewertung behält die Erzeugungsreihenfolge (deterministisch)
  const ranked = out.map((c, i) => ({ c, i })).sort((x, y) => x.c.unary - y.c.unary || x.i - y.i);
  return ranked.slice(0, MAX_CANDIDATES).map((x) => x.c);
}

/** Kandidaten aus den Lagen raws (je erlaubtem Bass); `applied` = unter der Melodie (kein Vorfilter nach dem Bereich). */
function voicedRaws(
  chord: Chord, rules: StyleRules, bpc: number, raws: readonly { shape: Shape; octave: number; upper: number[]; v: number }[],
  applied: boolean, bass?: number,
): Voiced[] {
  const minV = applied ? Infinity : Math.min(...raws.map((r) => r.v));
  const out: Voiced[] = [];
  for (const r of raws) {
    if (r.v > minV) continue;
    const lowest = r.upper[0];
    const mean = r.upper.reduce((s, n) => s + n, 0) / r.upper.length;
    const basses: number[] = [];
    for (let b = bpc; b <= lowest - 12; b += 12) {
      if (b >= Math.max(BASS_MIN, rules.bass.low) && b <= rules.bass.high) basses.push(b);
    }
    if (!basses.length) {
      let b = lowest - 12;
      while (pcOf(b) !== bpc) b--;
      while (b < BASS_MIN) b += 12;
      basses.push(b);
    }
    for (const b of basses) {
      if (bass !== undefined && b !== bass) continue;
      // Bass außerhalb seines Bereichs nur im Notfall (kein Kandidat im Bereich): wie die Oberstimmen je Halbton bestraft
      const bassOut = Math.max(0, rules.bass.low - b) + Math.max(0, b - rules.bass.high);
      const unary =
        (r.v + bassOut) * rules.w.range +
        Math.abs(mean - rules.upper.center) * rules.w.drift +
        (Math.max(0, mean - rules.upper.center - DRIFT_FREE) ** 2 + Math.max(0, rules.upper.center - mean - DRIFT_FREE_LOW) ** 2) * rules.w.driftFar +
        Math.abs(b - rules.bass.center) * rules.w.bassDrift +
        r.shape.penalty;
      const bassOctave = (b - bpc) / 12 - 1;
      out.push(voiced(withFields(chord, r.shape, r.octave, bassOctave), b, r.upper, unary, r.v));
    }
  }
  return out;
}

/** Erreichbare Spitzentöne (Halbtonabstand zum Grundton, 0–11) eines Akkords im Stil – Auswahl im Inspektor. */
export function topChoices(chord: Chord, style: LeadStyle): number[] {
  const rels = new Set<number>();
  for (const shape of shapesOf(chord, STYLE_RULES[style])) rels.add(pcOf(shape.offsets[shape.offsets.length - 1]));
  // Reihenfolge: Akkordtöne wie in QUALITIES, danach Optionen aufsteigend
  const order = QUALITIES[chord.quality].intervals.map((i) => semitones(i) % 12);
  const rank = (r: number) => (order.includes(r) ? order.indexOf(r) : 12 + r);
  return [...rels].sort((a, b) => rank(a) - rank(b));
}

