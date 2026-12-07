import { analyze, type Analysis } from "./analysis";
import { QUALITIES, chordNoteNames, chordSymbol, corePcs, makeChord, type Chord, type Quality } from "./chords";
import { diatonicChordsShared } from "./diatonic";
import { isMajorLike, type HarmonicFunction } from "./functions";
import { chroma, pcDistance, pretty } from "./notes";
import { buildPalette } from "./palette";
import { parseRoman } from "./roman";
import { getScale, type Key } from "./scales";
import { voiceChord } from "./voicing";
import { voiceLead, voiceLeadingCost } from "./voiceLeading";

export type Tier = "strong" | "soft" | "surprising";

/** Angefangenes Muster, das ein Vorschlag vervollständigt: ii–V–I, IV–iv–I, Quintfallkette. */
export type CadencePattern = "iiVI" | "ivMinorPlagal" | "fifthChain";

export type Reason =
  | { kind: "dominantResolution"; target: string; leadingTone?: { from: string; to: string } }
  | { kind: "dominantChain"; target: string }
  | { kind: "tritoneSubResolution"; target: string }
  | { kind: "passingDimResolution"; target: string }
  | { kind: "backdoorResolution" }
  | { kind: "deceptive" }
  | { kind: "susResolution" }
  | { kind: "fifthDown" }
  | { kind: "subdominantToDominant" }
  | { kind: "plagal" }
  | { kind: "commonTones"; count: number }
  | { kind: "stepwise" }
  | { kind: "leaveTonic" }
  | { kind: "borrowed"; source: string }
  | { kind: "chromaticMediant" }
  | { kind: "tritoneSubInstead" }
  | { kind: "backdoor" }
  | { kind: "secondaryDominant"; target: string }
  | { kind: "enterPassingDim"; target: string }
  | { kind: "contextCadence"; pattern: CadencePattern }
  | { kind: "start"; func: HarmonicFunction }
  | { kind: "startRoot" };

export interface Suggestion {
  chord: Chord;
  analysis: Analysis;
  tier: Tier;
  score: number;
  /** [0] ist der Hauptgrund (Regel mit dem höchsten Gewicht). */
  reasons: Reason[];
}

export interface Suggestions {
  strong: Suggestion[];
  soft: Suggestion[];
  surprising: Suggestion[];
}

interface Hit {
  tier: Tier;
  weight: number;
  reason: Reason;
}

/** Gewichte: stark 60–100, weich 30–59, überraschend 10–29. */
const W = {
  dominantResolution: 100,
  tritoneSubResolution: 95,
  passingDimResolution: 90,
  backdoorResolution: 85,
  dominantChain: 82,
  deceptive: 80,
  susResolution: 80,
  fifthDown: 75,
  subdominantToDominant: 70,
  plagal: 65,
  leaveTonic: 45,
  commonTones: 40,
  stepwise: 35,
  borrowed: 25,
  chromaticMediant: 22,
  tritoneSubInstead: 20,
  backdoor: 18,
  secondaryDominant: 15,
  enterPassingDim: 12,
} as const;

export const CONTEXT_BONUS = 25;
/** Höchstens so viele Punkte kommen aus Treffern unterhalb der Stufe des Hauptgrunds. */
export const LOWER_TIER_CAP = 10;

const DOMINANT_QUALITIES: Quality[] = ["maj", "7", "7sus4"];
const LEADING_QUALITIES: Quality[] = ["dim", "dim7", "m7b5"];
/** Chromatische Medianten: Dur-Klänge ohne Dominantseptime. */
const MEDIANT_QUALITIES: Quality[] = ["maj", "maj7", "6"];

const hasMinorThird = (c: Chord) => QUALITIES[c.quality].minorThird;
const isDim = (c: Chord) => c.quality === "dim" || c.quality === "dim7";
const sameRoot = (a: Chord, b: Chord) => chroma(a.root) === chroma(b.root);

const fifthOf = (c: Chord) => QUALITIES[c.quality].intervals[2];

/** Gleicher Grundton, gleiche Terz und Quinte (z. B. Dm7 erfüllt das Ziel Dm, Dm7♭5 nicht). */
function matchesTarget(k: Chord, target: Chord): boolean {
  return sameRoot(k, target) && hasMinorThird(k) === hasMinorThird(target) && fifthOf(k) === fifthOf(target);
}

/** Funktionsharmonische Regeln nur für siebentönige Skalen mit reiner Quinte. */
function isFunctional(key: Key): boolean {
  const ivls = getScale(key.scale).intervals;
  return ivls.length === 7 && ivls.includes("5P");
}

interface Ctx {
  key: Key;
  functional: boolean;
  semis: (c: Chord) => number;
  info: (c: Chord) => Analysis;
  tonic: Chord | undefined;
}

/** Auflösungsziel eines dominantischen Bezugsakkords und die Art der Auflösung. */
function resolutionOf(r: Chord, ar: Analysis, ctx: Ctx): { target: Chord; kind: Reason["kind"] } | null {
  if (ar.target) {
    if (ar.category === "tritoneSub") return { target: ar.target, kind: "tritoneSubResolution" };
    if (ar.category === "passingDim") return { target: ar.target, kind: "passingDimResolution" };
    return { target: ar.target, kind: "dominantResolution" };
  }
  if (!ctx.tonic) return null;
  const s = ctx.semis(r);
  if (s === 7 && DOMINANT_QUALITIES.includes(r.quality) && ar.func === "D") return { target: ctx.tonic, kind: "dominantResolution" };
  if (s === 11 && LEADING_QUALITIES.includes(r.quality)) return { target: ctx.tonic, kind: "dominantResolution" };
  if (s === 10 && r.quality === "7" && isMajorLike(ctx.key)) return { target: ctx.tonic, kind: "backdoorResolution" };
  return null;
}

function leadingTone(r: Chord, k: Chord): { from: string; to: string } | undefined {
  const lt = (chroma(k.root) + 11) % 12;
  const name = chordNoteNames(r).find((n) => chroma(n) === lt);
  return name ? { from: pretty(name), to: pretty(k.root) } : undefined;
}

function rules(r: Chord, k: Chord, ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  const ar = ctx.info(r);
  const ak = ctx.info(k);
  const bothDiatonic = ar.category === "diatonic" && ak.category === "diatonic";
  const step = (ctx.semis(k) - ctx.semis(r) + 12) % 12;
  const kSym = chordSymbol(k);

  if (ctx.functional) {
    const res = resolutionOf(r, ar, ctx);
    // Tonika-Ziele: eine Zwischendominante auf der Tonika (C7 in C) erfüllt sie nicht.
    const tonicTarget = (t: Chord) => ctx.semis(t) === 0;
    if (res && matchesTarget(k, res.target) && !(tonicTarget(res.target) && ak.category === "secondary")) {
      const kind = res.kind;
      if (kind === "dominantResolution") {
        hits.push({ tier: "strong", weight: W.dominantResolution, reason: { kind, target: kSym, leadingTone: leadingTone(r, k) } });
      } else if (kind === "tritoneSubResolution" || kind === "passingDimResolution") {
        hits.push({ tier: "strong", weight: W[kind], reason: { kind, target: kSym } });
      } else if (kind === "backdoorResolution") {
        hits.push({ tier: "strong", weight: W.backdoorResolution, reason: { kind } });
      }
    }

    // Dominantkette: R löst auf eine Nebenstufe auf, K steht als Dominante auf deren Grundton und löst weiter auf.
    // Erfüllt K das Ziel schon (D7 → G7), zählt nur die Auflösung.
    const chainable = res?.kind === "dominantResolution" && !tonicTarget(res.target) && !matchesTarget(k, res.target);
    if (res && chainable && sameRoot(k, res.target) && (k.quality === "7" || k.quality === "maj")) {
      const next = resolutionOf(k, ak, ctx);
      if (next?.kind === "dominantResolution") {
        hits.push({ tier: "strong", weight: W.dominantChain, reason: { kind: "dominantChain", target: chordSymbol(next.target) } });
      }
    }

    const rIsV = ctx.semis(r) === 7 && DOMINANT_QUALITIES.includes(r.quality) && ar.func === "D";
    const deceptiveSemis = isMajorLike(ctx.key) ? 9 : 8;
    if (rIsV && ctx.semis(k) === deceptiveSemis && ak.category === "diatonic") {
      hits.push({ tier: "strong", weight: W.deceptive, reason: { kind: "deceptive" } });
    }

    if ((r.quality === "sus4" || r.quality === "7sus4") && sameRoot(r, k) && (k.quality === "maj" || k.quality === "7")) {
      hits.push({ tier: "strong", weight: W.susResolution, reason: { kind: "susResolution" } });
    }

    // In Moll-artigen Tonarten nur zur Dur-Dominante (E7 in a-Moll, nicht Em7), auch wenn sie dort geborgt ist (Dorisch).
    const toDominant = isMajorLike(ctx.key)
      ? ak.func === "D" && ak.category === "diatonic" && !isDim(k)
      : k.quality === "maj" || k.quality === "7";
    if (ar.func === "S" && ctx.semis(k) === 7 && toDominant) {
      hits.push({ tier: "strong", weight: W.subdominantToDominant, reason: { kind: "subdominantToDominant" } });
    }

    if (ar.func === "S" && ctx.semis(r) === 5 && ctx.tonic && matchesTarget(k, ctx.tonic) && ak.category !== "secondary") {
      hits.push({ tier: "strong", weight: W.plagal, reason: { kind: "plagal" } });
    }

    if (ctx.semis(r) === 0 && ar.func === "T" && ak.func === "S" && ak.category === "diatonic" && !isDim(k)) {
      hits.push({ tier: "soft", weight: W.leaveTonic, reason: { kind: "leaveTonic" } });
    }

    if (ak.category === "borrowed" && ak.source) {
      hits.push({ tier: "surprising", weight: W.borrowed, reason: { kind: "borrowed", source: ak.source } });
    }

    if (ar.func === "S" && ak.category === "tritoneSub" && ctx.semis(k) === 1) {
      hits.push({ tier: "surprising", weight: W.tritoneSubInstead, reason: { kind: "tritoneSubInstead" } });
    }

    if (ar.func === "S" && ctx.semis(k) === 10 && k.quality === "7" && isMajorLike(ctx.key)) {
      hits.push({ tier: "surprising", weight: W.backdoor, reason: { kind: "backdoor" } });
    }

    if (ak.category === "secondary" && ak.target) {
      hits.push({ tier: "surprising", weight: W.secondaryDominant, reason: { kind: "secondaryDominant", target: chordSymbol(ak.target) } });
    }

    if (ak.category === "passingDim" && ak.target && step === 1) {
      hits.push({ tier: "surprising", weight: W.enterPassingDim, reason: { kind: "enterPassingDim", target: chordSymbol(ak.target) } });
    }
  }

  // Modusunabhängige Regeln
  if (bothDiatonic && step === 5 && !isDim(k)) {
    hits.push({ tier: "strong", weight: W.fifthDown, reason: { kind: "fifthDown" } });
  }

  if (bothDiatonic) {
    const rp = new Set(corePcs(r));
    const count = corePcs(k).filter((p) => rp.has(p)).length;
    if (count >= 2) hits.push({ tier: "soft", weight: W.commonTones + count, reason: { kind: "commonTones", count } });
    if ([1, 2, 10, 11].includes(step) && !isDim(k)) {
      hits.push({ tier: "soft", weight: W.stepwise, reason: { kind: "stepwise" } });
    }
  }

  if (MEDIANT_QUALITIES.includes(r.quality) && MEDIANT_QUALITIES.includes(k.quality) && [3, 4, 8, 9].includes(step) && ak.category !== "diatonic") {
    hits.push({ tier: "surprising", weight: W.chromaticMediant, reason: { kind: "chromaticMediant" } });
  }

  return hits;
}

/** Bonus für angefangene Muster über den Vorgänger p. */
function contextBonus(p: Chord | null, r: Chord, k: Chord, ctx: Ctx): Reason | null {
  if (!p || !ctx.functional) return null;
  const ap = ctx.info(p);
  const ar = ctx.info(r);
  const [sp, sr, sk] = [ctx.semis(p), ctx.semis(r), ctx.semis(k)];
  if (sp === 2 && ap.func === "S" && sr === 7 && ar.func === "D" && sk === 0 && !isDim(k)) {
    return { kind: "contextCadence", pattern: "iiVI" };
  }
  if (sp === 5 && !hasMinorThird(p) && sr === 5 && hasMinorThird(r) && sk === 0 && !isDim(k)) {
    return { kind: "contextCadence", pattern: "ivMinorPlagal" };
  }
  // Nur nach Zwischendominanten (nicht nach Durchgängen oder Tritonus-Substituten).
  if (ap.category === "secondary" && ap.target && matchesTarget(r, ap.target) && (sk - sr + 12) % 12 === 5 && !isDim(k)) {
    return { kind: "contextCadence", pattern: "fifthChain" };
  }
  return null;
}

function candidates(key: Key, sevenths: boolean): Chord[] {
  const out = buildPalette(key, sevenths).flatMap((row) => row.entries.map((e) => e.chord));
  const extra = [
    ...["♭III", "♭VI", "III", "VI"].map((r) => r + (sevenths ? "maj7" : "")),
    "♭VII7",
    // Verminderte Durchgänge: in Dur zu ii, iii, V, vi; in Moll zu iv und zur Dur-Dominante.
    ...(isMajorLike(key) ? ["♯i", "♯ii", "♯iv", "♯v"] : ["iii", "♯iv"]).map((r) => r + (sevenths ? "°7" : "°")),
  ];
  for (const r of extra) {
    const c = parseRoman(r, key);
    if (c) out.push(c);
  }
  const seen = new Set<string>();
  return out.filter((c) => {
    const s = chordSymbol(c);
    if (seen.has(s)) return false;
    seen.add(s);
    return true;
  });
}

const START_MAJOR = [0, 9, 5, 2];
const START_MINOR = [0, 8, 5, 3];

function startSuggestions(key: Key, sevenths: boolean, info: (c: Chord) => Analysis): Suggestions {
  const diatonic = diatonicChordsShared(key, sevenths);
  if (!isFunctional(key)) {
    // Ohne Funktionsharmonik nur der Akkord auf dem Grundton, auch wenn er vermindert oder übermäßig ist.
    const found = diatonic.find((d) => pcDistance(key.tonic, d.root) === 0);
    if (!found) return { strong: [], soft: [], surprising: [] };
    const chord = makeChord(found.root, found.quality);
    return { strong: [{ chord, analysis: info(chord), tier: "strong", score: 100, reasons: [{ kind: "startRoot" }] }], soft: [], surprising: [] };
  }
  const degrees = isMajorLike(key) ? START_MAJOR : START_MINOR;
  const out: Suggestions = { strong: [], soft: [], surprising: [] };
  degrees.forEach((s, i) => {
    const found = diatonic.find((d) => pcDistance(key.tonic, d.root) === s);
    if (!found || isDim(found)) return;
    const chord = makeChord(found.root, found.quality);
    const analysis = info(chord);
    const tier: Tier = i === 0 ? "strong" : "soft";
    out[tier].push({ chord, analysis, tier, score: 100 - i, reasons: [{ kind: "start", func: analysis.func ?? "T" }] });
  });
  return out;
}

/**
 * Nachfolger-Vorschläge für den Bezugsakkord ref (mit Vorgänger prev) in drei Stufen.
 * Ohne Bezugsakkord gibt es Startvorschläge. Das Ergebnis ist deterministisch.
 */
export interface SuggestOptions {
  /** true: alle überraschenden Kandidaten, ohne Kopplung an den Bezugsakkord. */
  all?: boolean;
}

/** Überraschende Gründe, die ohnehin vom Bezugsakkord abhängen und immer bleiben. */
const BOUND_SURPRISES: Reason["kind"][] = ["chromaticMediant", "tritoneSubInstead", "backdoor", "enterPassingDim"];

/** Anzahl weicher Vorschläge, die neben allen starken als „Hauptnachfolger“ gelten. */
const MAIN_SOFT = 2;

/**
 * Koppelt die Stufe „Überraschend“ an den Bezugsakkord. Hauptnachfolger sind alle starken und die ersten
 * MAIN_SOFT weichen Vorschläge. Geborgte Akkorde bleiben nur als Ersatz eines Hauptnachfolgers auf derselben
 * Stufe (iv statt IV) oder mit Quintfall bzw. Halbtonschritt vom Bezug; Zwischendominanten nur, wenn ihr Ziel
 * ein Hauptnachfolger ist.
 */
function coupleSurprises(out: Suggestions, ref: Chord): Suggestion[] {
  const main = [...out.strong, ...out.soft.slice(0, MAIN_SOFT)];
  const roots = new Set(main.map((s) => chroma(s.chord.root)));
  return out.surprising.filter((s) => {
    if (s.reasons.some((r) => BOUND_SURPRISES.includes(r.kind))) return true;
    const first = s.reasons[0];
    if (first.kind === "borrowed") {
      const step = (chroma(s.chord.root) - chroma(ref.root) + 12) % 12;
      return roots.has(chroma(s.chord.root)) || [1, 5, 11].includes(step);
    }
    if (first.kind === "secondaryDominant") {
      const target = s.analysis.target;
      return !!target && main.some((c) => matchesTarget(c.chord, target));
    }
    return true;
  });
}

export function suggestNext(
  ref: Chord | null,
  prev: Chord | null,
  key: Key,
  sevenths: boolean,
  opts: SuggestOptions = {},
): Suggestions {
  const cache = new Map<string, Analysis>();
  const info = (c: Chord) => {
    const id = `${c.root}|${c.quality}`;
    let a = cache.get(id);
    if (!a) {
      a = analyze(c, key);
      cache.set(id, a);
    }
    return a;
  };
  if (!ref) return startSuggestions(key, sevenths, info);

  const tonic = diatonicChordsShared(key, false).find((d) => pcDistance(key.tonic, d.root) === 0);
  const ctx: Ctx = { key, functional: isFunctional(key), semis: (c) => pcDistance(key.tonic, c.root), info, tonic };
  const refNotes = voiceChord(ref);

  const scored = candidates(key, sevenths)
    .filter((k) => !(sameRoot(k, ref) && k.quality === ref.quality))
    .map((k, index) => {
      const hits = rules(ref, k, ctx).sort((a, b) => b.weight - a.weight);
      if (!hits.length) return null;
      const reasons = hits.map((h) => h.reason);
      // Stufe des Hauptgrunds zählt voll, niedrigere Stufen höchstens LOWER_TIER_CAP Punkte.
      const tier = hits[0].tier;
      const main = hits.filter((h) => h.tier === tier).reduce((sum, h) => sum + h.weight, 0);
      const lower = hits.filter((h) => h.tier !== tier).reduce((sum, h) => sum + h.weight, 0);
      let score = main + Math.min(LOWER_TIER_CAP, lower);
      const bonus = contextBonus(prev, ref, k, ctx);
      if (bonus) {
        score += CONTEXT_BONUS;
        reasons.splice(1, 0, bonus);
      }
      const cost = voiceLeadingCost(refNotes, voiceChord(voiceLead(refNotes, k)));
      const s: Suggestion = { chord: k, analysis: info(k), tier, score, reasons };
      return { s, cost, index };
    })
    .filter((x): x is { s: Suggestion; cost: number; index: number } => x !== null)
    .sort((a, b) => b.s.score - a.s.score || a.cost - b.cost || a.index - b.index);

  const out: Suggestions = { strong: [], soft: [], surprising: [] };
  for (const { s } of scored) out[s.tier].push(s);
  if (!opts.all) out.surprising = coupleSurprises(out, ref);
  return out;
}
