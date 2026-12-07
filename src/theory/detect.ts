import { borrowSources, fitsKey } from "./analysis";
import {
  EXTENSIONS, QUALITIES, QUALITY_ORDER, chordNoteNames, chordSymbol, corePcs, makeChord, sortExtensions,
  type Chord, type Extension, type Quality,
} from "./chords";
import { PC_NAMES, chroma, pretty, semitones, simpleName, transpose } from "./notes";
import { scaleNotes, scalePcs, type Key } from "./scales";
import { suggestNext } from "./suggest";

const EXT_BY_SEMIS: Record<number, Extension> = { 1: "b9", 2: "9", 3: "#9", 5: "11", 6: "#11", 8: "b13", 9: "13" };

export function detectChord(midis: number[]): Chord | null {
  if (midis.length < 2) return null;
  const sorted = [...midis].sort((a, b) => a - b);
  const bassPc = sorted[0] % 12;
  const pcs = [...new Set(sorted.map((m) => m % 12))];
  const roots = [bassPc, ...pcs.filter((p) => p !== bassPc)];
  let best: Chord | null = null;
  let bestScore = Infinity;
  for (const rootPc of roots) {
    for (let qIdx = 0; qIdx < QUALITY_ORDER.length; qIdx++) {
      const quality = QUALITY_ORDER[qIdx];
      const core = corePcs({ root: PC_NAMES[rootPc], quality });
      if (!core.every((p) => pcs.includes(p))) continue;
      const extras = pcs.filter((p) => !core.includes(p));
      const exts = extras.map((p) => EXT_BY_SEMIS[(p - rootPc + 12) % 12]);
      if (exts.some((e) => e === undefined)) continue;
      const score = (rootPc === bassPc ? 0 : 10) + extras.length + qIdx * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = makeChord(PC_NAMES[rootPc], quality, {
          extensions: exts,
          bass: rootPc === bassPc ? undefined : PC_NAMES[bassPc],
        });
      }
    }
  }
  return best;
}

/** Anzuzeigender Akkord: bei mindestens zwei eigenen Tönen der erkannte, sonst der Akkord selbst. */
export function displayChord(c: Chord): Chord {
  if (!c.customNotes || c.customNotes.length < 2) return c;
  return detectChord(c.customNotes) ?? c;
}

/**
 * Angezeigtes Akkordsymbol (Timeline, Inspektor, Leadsheet, Text-Export, Notenansicht – überall gleich): in der neuen
 * Darstellung ist die Umkehrung der Bass (Nutzerwahl) und steht als Slash im Symbol („G/B“); die alte Darstellung
 * zeigt kein Slash für Umkehrungen (dort ist die Umkehrung nur die Lage).
 */
export function shownSymbol(c: Chord): string {
  const shown = displayChord(c);
  return c.split ? detectionLabel(shown) : chordSymbol(shown);
}

/** Symbol für „kein Akkord“ (N.C.) – Timeline, Leadsheet, Text-Export; international gleich. */
export const NC_SYMBOL = "N.C.";

/** Angezeigtes Symbol eines Platzes der Folge: Akkord (`shownSymbol`) bzw. „N.C.“ (null). */
export function slotSymbol(c: Chord | null): string {
  return c ? shownSymbol(c) : NC_SYMBOL;
}

/**
 * Akkord fürs Griffbild im Inspektor: in der neuen Darstellung ist die Umkehrung der Bass – der
 * Griff hat diesen Ton als tiefsten wie ein Slash-Bass („G/B“; eingespieltes C/E mit E im Bass), Symbol und
 * gemerkter Griff gehören zu diesem Akkord. Eigene Töne: der erkannte Akkord; alte Darstellung unverändert (dort ist
 * die Umkehrung nur die Lage). Die Griffbild-Leiste des Leadsheets bleibt bewusst ohne Bass.
 */
export function gripChord(c: Chord): Chord {
  const shown = displayChord(c);
  if (!c.split || shown !== c || c.bass || !c.inversion) return shown;
  const bass = chordNoteNames({ ...c, extensions: [] })[c.inversion];
  return bass ? { ...c, bass: simpleName(bass) } : c;
}

// ---------------------------------------------------------------------------------------------
// Erkennung im Tonart-Kontext (MIDI-In, Tastatur-Spiel)

export interface DetectContext {
  /** Laufender Timeline-Akkord (gleiche Tonklassen → Bonus). */
  running?: Chord | null;
  /** Zuletzt erkannter Akkord (Quintfall bzw. starker Nachfolger → Bonus). */
  previous?: Chord | null;
}

/** Anzeige einer Erkennung (Text über i18n/format/detect.ts). */
export type DetectionLabel =
  /** Ein Ton (schon `pretty`), z. B. „C♯“. */
  | { kind: "note"; note: string }
  /** Zwei Tonklassen: Bass (schon `pretty`) und Abstand des anderen Tons in Halbtönen (1–11). */
  | { kind: "interval"; note: string; interval: number }
  /** Akkordsymbol mit Bass der Umkehrung („C/E“, siehe detectionLabel). */
  | { kind: "chord"; symbol: string };

export interface Detection {
  /** Bester Akkord; null bei weniger als drei Tonklassen oder ohne Deutung. */
  chord: Chord | null;
  /** Bis zu zwei weitere Deutungen derselben Töne (z. B. Am7/C zu C6). */
  alternatives: Chord[];
  /** Anzeige: Akkord, Ton oder Intervall über dem Bass. */
  label: DetectionLabel | null;
}

const DIM_LIKE: Quality[] = ["dim", "dim7", "m7b5"];
/**
 * Nur echte Septakkorde dürfen die Quinte weglassen (Shell 1-3-7): C6 ohne Quinte ist Am/C, D7sus4 ohne Quinte
 * über D-G-C-E ist C/D, Dreiklänge ohne Quinte sind Intervalle.
 */
const FIFTH_OPTIONAL: Quality[] = ["7", "maj7", "m7", "mMaj7"];
const DOMINANT_LIKE: Quality[] = ["7", "7sus4", "7#5"];
/** Alterierte Optionen nur auf Dominanten (sonst würde z. B. Cmaj7/E zu Em(add♭13)). */
const ALTERED: Extension[] = ["b9", "#9", "b13"];

const BASS_PENALTY = 10;
/** Zusätzlich, wenn der Bass kein Akkordton ist (Slash-Akkord): Am7/G vor Am/G. */
const SLASH_PENALTY = 1;
const MISSING_FIFTH = 0.5;
const DIATONIC_BONUS = 1.5;
const RUNNING_BONUS = 2;
const PREVIOUS_BONUS = 0.5;
const ALT_RANGE = 1.5;
/** Gleicher Tonvorrat wie ein m7 (C6 = Am7): m7 vorziehen, Kontext-Boni (≥ 0,5) können das umkehren. */
const SIXTH_PENALTY = 0.2;
const MAX_ALTERNATIVES = 2;

const pcOf = (m: number) => ((m % 12) + 12) % 12;

/**
 * Schreibweise einer Tonklasse in der Tonart: Tonleiter-Name, sonst aus der gleichnamigen bzw. verwandten Tonart
 * (borrowSources), sonst als Nachbarton – bei verminderten Akkorden erhöht (C♯°7 in C), sonst erniedrigt (D♭ in C).
 * Ohne Doppelvorzeichen (simpleName).
 *
 * Mit Qualität (Grundton eines Akkords) außerhalb der Tonleiter werden die Kandidaten (geborgt, erhöht, erniedrigt)
 * am ganzen Akkord bewertet: möglichst viele Akkordtöne mit Tonleiter-Namen, keine Doppelvorzeichen (F♯7 in C statt
 * G♭7, C♯7 in G statt D♭7; wie die Zwischendominanten des Tastatur-Spiels). Bei Gleichstand gilt die obige Reihenfolge.
 */
export function spellPc(pc: number, key: Key, quality?: Quality): string {
  const p = pcOf(pc);
  const own = scaleNotes(key);
  const keep = (n: string) => simpleName(n, own);
  const inScale = own.find((n) => chroma(n) === p);
  if (inScale) return keep(inScale);
  const candidates: string[] = [];
  for (const source of borrowSources(key)) {
    const n = scaleNotes({ tonic: key.tonic, scale: source }).find((x) => chroma(x) === p);
    if (n) {
      candidates.push(keep(n));
      break;
    }
  }
  const below = own.find((n) => chroma(n) === pcOf(p - 1));
  const above = own.find((n) => chroma(n) === pcOf(p + 1));
  const sharp = below ? keep(transpose(below, "1A")) : null;
  const flat = above ? keep(transpose(above, "-1A")) : null;
  const preferSharp = quality !== undefined && DIM_LIKE.includes(quality);
  for (const n of preferSharp ? [sharp, flat] : [flat, sharp]) if (n && !candidates.includes(n)) candidates.push(n);
  if (!candidates.length) return PC_NAMES[p];
  if (quality === undefined || candidates.length === 1) return candidates[0];
  let best = candidates[0];
  let bestCost = Infinity;
  for (const root of candidates) {
    const cost = spellingCost(root, quality, own);
    if (cost < bestCost) {
      bestCost = cost;
      best = root;
    }
  }
  return best;
}

/** Kosten einer Schreibweise: Akkordtöne ohne Tonleiter-Namen, Doppelvorzeichen zählen dreifach. */
function spellingCost(root: string, quality: Quality, scale: string[]): number {
  return chordNoteNames(makeChord(root, quality)).reduce(
    (sum, n) => sum + (/##|bb/.test(n) ? 3 : scale.includes(n) ? 0 : 1),
    0,
  );
}

/** Grobe Akkordfamilie für den Vergleich mit Vorschlägen (C, C6, C7, Cmaj7 → „maj“). */
function family(q: Quality): string {
  if (DIM_LIKE.includes(q)) return "dim";
  if (q === "aug" || q === "7#5" || q === "maj7#5") return "aug";
  if (q === "sus2" || q === "sus4" || q === "7sus4") return "sus";
  return QUALITIES[q].minorThird ? "m" : "maj";
}

function chordPcs(c: Chord): Set<number> {
  const r = chroma(c.root);
  const out = new Set(corePcs(c));
  for (const e of c.extensions) out.add(pcOf(r + semitones(EXTENSIONS[e])));
  if (c.bass) out.add(chroma(c.bass));
  return out;
}

const sameSet = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x));

/** Starke Nachfolger je (Vorgänger-Grundton, Qualität, Tonart): suggestNext kostet ≈ 1 ms, Erkennung läuft je Griff. */
const strongCache = new Map<string, Set<string>>();
const STRONG_CACHE_SIZE = 32;

function strongFollowers(prev: Chord, key: Key): Set<string> {
  const id = `${chroma(prev.root)}|${prev.quality}|${key.tonic}|${key.scale}`;
  let set = strongCache.get(id);
  if (!set) {
    const s = suggestNext(prev, null, key, !QUALITIES[prev.quality].isTriad).strong;
    set = new Set(s.map((x) => `${chroma(x.chord.root)}|${family(x.chord.quality)}`));
    if (strongCache.size >= STRONG_CACHE_SIZE) strongCache.delete(strongCache.keys().next().value!);
    strongCache.set(id, set);
  }
  return set;
}

interface Candidate {
  chord: Chord;
  /** Gesamtbewertung (kleiner = besser). */
  score: number;
  /** Bewertung ohne Bass-Strafe und Kontext-Boni (für Alternativen). */
  intrinsic: number;
  extras: number;
}

/** Bezeichnung inklusive Bass einer Umkehrung („C/E“). */
export function detectionLabel(c: Chord): string {
  if (c.bass || !c.inversion) return chordSymbol(c);
  const bass = chordNoteNames({ ...c, extensions: [] })[c.inversion];
  return bass ? chordSymbol({ ...c, bass: simpleName(bass) }) : chordSymbol(c);
}

/**
 * Akkorderkennung im Kontext einer Tonart: fehlende reine Quinte bei Sept- und Sextakkorden
 * (Shell-Voicings), Umkehrung als `inversion`, fremder Bass als Slash-Akkord, Oktave aus der gespielten Lage,
 * Schreibweise der Tonart, Boni für leitereigene, laufende und auf den Vorgänger passende Akkorde.
 */
export function detectChordInKey(midis: number[], key: Key, context: DetectContext = {}): Detection {
  const sorted = [...new Set(midis.filter((m) => Number.isInteger(m) && m >= 0 && m <= 127))].sort((a, b) => a - b);
  if (!sorted.length) return { chord: null, alternatives: [], label: null };
  const bass = sorted[0];
  const bassPc = pcOf(bass);
  const pcs = new Set(sorted.map(pcOf));
  if (pcs.size === 1) return { chord: null, alternatives: [], label: { kind: "note", note: pretty(spellPc(bassPc, key)) } };
  if (pcs.size === 2) {
    const other = [...pcs].find((p) => p !== bassPc)!;
    const label: DetectionLabel = { kind: "interval", note: pretty(spellPc(bassPc, key)), interval: pcOf(other - bassPc) };
    return { chord: null, alternatives: [], label };
  }
  const upper = new Set(sorted.slice(1).map(pcOf));
  const runningPcs = context.running ? chordPcs(context.running) : null;
  const runningRoot = context.running ? chroma(context.running.root) : null;
  let strong: Set<string> | null = null;
  const strongNext = () => (strong ??= strongFollowers(context.previous!, key));

  const cands: Candidate[] = [];
  for (const rootPc of pcs) {
    QUALITY_ORDER.forEach((quality, qIdx) => {
      const def = QUALITIES[quality];
      const core = def.intervals.map((i) => pcOf(rootPc + semitones(i)));
      const fifthIdx = def.intervals.indexOf("5P");
      const required = core.filter((_, i) => i !== fifthIdx);
      if (!required.every((p) => pcs.has(p))) return;
      const complete = core.every((p) => pcs.has(p));
      if (!complete && !FIFTH_OPTIONAL.includes(quality)) return;
      const inversion = core.indexOf(bassPc);
      const slash = inversion < 0;
      const pool = slash ? upper : pcs;
      const extraPcs = [...pool].filter((p) => !core.includes(p));
      const exts = extraPcs.map((p) => EXT_BY_SEMIS[pcOf(p - rootPc)]);
      if (exts.some((e) => e === undefined || (ALTERED.includes(e) && !DOMINANT_LIKE.includes(quality)))) return;
      const root = spellPc(rootPc, key, quality);
      // Lage: Grundton so, dass voiceChord den gespielten Bass wiedergibt
      const rootMidi = slash ? bass + pcOf(rootPc - bassPc) : bass - pcOf(bassPc - rootPc);
      const shell = !complete && !slash && inversion === 0;
      const chord = makeChord(root, quality, {
        extensions: sortExtensions(exts),
        inversion: slash ? 0 : inversion,
        bass: slash ? spellPc(bassPc, key) : undefined,
        voicing: shell ? "shell" : "close",
        octave: Math.floor(rootMidi / 12) - 1,
      });
      const diatonic = fitsKey(chord, key) && (!slash || scalePcs(key).has(bassPc)) ? DIATONIC_BONUS : 0;
      const intrinsic =
        extraPcs.length + (complete ? 0 : MISSING_FIFTH) + (quality === "6" ? SIXTH_PENALTY : 0) + qIdx * 0.01 - diatonic;
      let score = intrinsic + (rootPc === bassPc ? 0 : BASS_PENALTY + (slash ? SLASH_PENALTY : 0));
      if (runningPcs && runningRoot === rootPc && sameSet(chordPcs(chord), runningPcs)) score -= RUNNING_BONUS;
      if (context.previous) {
        const fifthFall = pcOf(chroma(context.previous.root) - rootPc) === 7;
        if (fifthFall || strongNext().has(`${rootPc}|${family(quality)}`)) score -= PREVIOUS_BONUS;
      }
      cands.push({ chord, score, intrinsic, extras: extraPcs.length });
    });
  }

  const usable = cands;
  if (!usable.length) return { chord: null, alternatives: [], label: null };
  usable.sort((a, b) => a.score - b.score);
  const best = usable[0];
  const id = (c: Chord) => `${chroma(c.root)}|${c.quality}`;
  const seen = new Set([id(best.chord)]);
  const alternatives: Chord[] = [];
  // Alternativen: gleich viele oder weniger Zusatztöne, Abstand ohne Bass-Strafe und Kontext-Boni;
  // Slash-Deutungen (Em/C zu Cmaj7) nur, wenn der beste Akkord selbst einer ist.
  for (const c of usable.slice(1)) {
    if (alternatives.length >= MAX_ALTERNATIVES) break;
    if (seen.has(id(c.chord)) || c.extras > best.extras || c.intrinsic - best.intrinsic > ALT_RANGE) continue;
    if (c.chord.bass && !best.chord.bass) continue;
    seen.add(id(c.chord));
    alternatives.push(c.chord);
  }
  return { chord: best.chord, alternatives, label: { kind: "chord", symbol: detectionLabel(best.chord) } };
}
