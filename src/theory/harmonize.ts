// Harmonisieren einer Melodie, rein: Abschnitte (Akkordwechsel-Raster) × Vorrat der Stufe →
// Akkordfolge mit den geringsten Kosten (dynamische Programmierung über die Abschnitte, bei „frei“ zusätzlich über die
// Länge jedes Akkords). Kosten = Melodie-Passung (Reibungs-Bewertung `melodyFit`, gewichtet nach Dauer und Betonung) +
// Übergang (Grundton-Bewegung, Funktion, Auflösung von Zwischendominanten, typische Wendungen der Stufe) + Vorliebe
// der Stufe + Schluss/Anfang + Wechsel-Kosten (frei) + Rauschen (Neu würfeln) + Abstand zu anderen Lösungen.
// Takt-Abbildung und Betonung kommen als Daten herein (theory/ importiert nichts aus anderen Modulen).
import { analyze } from "./analysis";
import { chordIntervals, chordKey, chordNoteNames, EXTENSIONS, QUALITIES, sortExtensions, type Chord, type Extension, type Quality } from "./chords";
import {
  MELODY_ACCENT_WEIGHT, melodyFitsOver, type FitNote, type MelodyBeat, type MelodyFitAt, type MelodyTone,
} from "./melodyFit";
import { chroma, semitones } from "./notes";
import { parseRomanSpelled } from "./roman";
import { hasMajorThird, scaleNotes, type Key } from "./scales";
import { HARMONY_VARIANTS, VARIANT_RULES, type HarmonyVariant, type VariantRules } from "./harmonyVariants";

/** Kleinster Abschnitt des Akkordwechsel-Rasters (Takt, ½ Takt bzw. Zählzeit). */
export interface HarmonyUnit {
  start: number;
  beats: number;
  /** Geltende Tonart (Tonartwechsel im Bereich bleiben). */
  key: Key;
  /** Takt (Index der Takt-Abbildung) des Anfangs. */
  bar: number;
  /** Stärke der Grenze am Anfang: 3 = Taktanfang, 2 = Taktmitte (`splitBar`), 1 = Zählzeit. */
  boundary: 1 | 2 | 3;
  /**
   * Tonart- bzw. Taktartwechsel beginnt hier: harte Grenze, kein Akkord reicht darüber hinweg (sonst wanderte der Wechsel
   * beim Ersetzen nach Startzeit an den Anfang des Akkords).
   */
  hard?: boolean;
}

/** Fester Akkord neben dem Bereich bzw. darin (Fixpunkt): Übergänge zählen, er selbst bleibt. */
export interface HarmonyContext {
  chord: Chord;
  key: Key;
}

export interface HarmonizeInput {
  /** Klingende Melodie (absolut, nach Beginn sortiert, einstimmig). */
  notes: readonly FitNote[];
  units: readonly HarmonyUnit[];
  /** Betonung und Zählzeit-Länge einer Position (Takt-Abbildung). */
  beatAt: (beat: number) => MelodyBeat;
  variant: HarmonyVariant;
  /** „frei“: die Engine legt die Wechsel (Akkorde aus mehreren Abschnitten, höchstens zwei Takte). */
  free?: boolean;
  /** Akkord vor bzw. nach dem Bereich (Übergang). */
  prev?: HarmonyContext | null;
  next?: HarmonyContext | null;
  /** Bereich beginnt am Folgenanfang bzw. endet am Folgenende (Anfang bzw. Schluss auf der Tonika). */
  atStart?: boolean;
  atEnd?: boolean;
  /** Neu würfeln: 0 = beste Lösung, sonst eine andere Lösung derselben Art. */
  seed?: number;
  /** Lösungen, von denen sich das Ergebnis hörbar unterscheiden soll (andere Stufen, frühere Würfe). */
  avoid?: readonly (readonly HarmonizedChord[])[];
  /**
   * Arbeitsmaß (Laufzeit-Tests, wie `LeadOptions.work`): zählt gerechnete Übergänge und Bewertungen einer Note über
   * einem Kandidaten – deterministisch, fängt algorithmische Regressionen ohne Uhr.
   */
  work?: HarmonizeWork;
}

export interface HarmonizeWork {
  transitions: number;
  fits: number;
}

/** Warum ein Akkord gewählt wurde (Text in i18n/format). */
export interface HarmonyReason {
  /** Stufe ohne Akkordart (z. B. „♭VII“, „V/ii“). */
  degree: string;
  /** Art aus der Analyse (leitereigen, Zwischendominante, Entlehnung …). */
  kind: ReturnType<typeof analyze>["kind"];
  /** Schlussakkord am Folgenende. */
  cadence: boolean;
  /** Nach der Melodie angehängte Optionen (Jazzig). */
  options: Extension[];
  /** Reibungen, die sich nicht vermeiden ließen (Vorrat zu klein für das gewählte Raster). */
  frictions: number;
}

export interface HarmonizedChord {
  start: number;
  beats: number;
  chord: Chord;
  key: Key;
  reason: HarmonyReason;
}

export interface Harmonization {
  chords: HarmonizedChord[];
  cost: number;
}

// Übergang ----------------------------------------------------------------------------------------------------------

/**
 * Kosten der Grundton-Bewegung (Halbtöne aufwärts, 0–11): Quintfall am billigsten (Rameau, „basse fondamentale“),
 * Quartfall/Sekunde aufwärts und Terzfall üblich, Sekunde abwärts (Rückung) und Terz aufwärts seltener, Halbton und
 * Tritonus selten; gleicher Grundton mit anderer Akkordart (C → Cm) mittel.
 */
export const ROOT_MOTION = [0.6, 1.2, 0.5, 0.8, 0.8, 0, 1.5, 0.5, 0.6, 0.6, 0.8, 1.2];
/** Derselbe Akkord im nächsten Abschnitt (fester Wechsel): erlaubt, aber Bewegung ist lieber. */
export const REPEAT = 0.4;
/** Dominante → Tonika (Bonus) bzw. Dominante → Subdominante (Rückung; Rock gleicht über `V>IV` aus). */
export const DOMINANT_TO_TONIC = -0.6;
export const DOMINANT_TO_SUB = 0.6;
/**
 * Zwischendominante bzw. Tritonus-Substitut: aufgelöst (Bonus) bzw. nicht aufgelöst. Nicht aufgelöst kostet nur mit
 * Dominantseptakkord-Qualität: ein Dur-Dreiklang auf einer Nebenstufe (Rock-IV in Moll, chromatische
 * Mediante III/VI, Pikardie-I) klingt nicht als unaufgelöste Dominante – die Analyse deutet ihn nur so.
 */
export const RESOLVED = -1.0;
export const UNRESOLVED = 2.5;
/** ii–V (Mollseptakkord → Dominantseptakkord eine Quarte höher), auch zu Zwischenzielen. */
export const TWO_FIVE = -0.6;

// Rhythmus „frei“ ---------------------------------------------------------------------------------------------------

/** Wechsel-Kosten nach der Stärke der Grenze: am Taktanfang billig, in der Taktmitte mittel, auf der Zählzeit teuer. */
export const CHANGE_AT: Record<1 | 2 | 3, number> = { 3: 0.5, 2: 1.6, 1: 3.5 };
/** Ein Akkord, der mitten im Takt beginnt und über den nächsten Taktanfang reicht (Synkope der Harmonie). */
export const SYNCOPATED = 1.0;
/** Längster Akkord bei „frei“ (Takte) – „mindestens je zwei Takte ein Wechsel“. */
export const MAX_FREE_BARS = 2;

/**
 * Abstand zu anderen Lösungen (gleiche Ergebnisse zweier Stufen werden durch die nächstbeste andere
 * Lösung ersetzt): Kosten je Beat mit gleichem Akkord, gestaffelt, bis sich das Ergebnis unterscheidet – begrenzt, damit
 * der Abstand nie unpassende Akkorde erzwingt (dann bleibt die Lösung ähnlich). Anfang und Schluss auf der Tonika
 * zählen nicht (sie gehören zu jeder Stufe).
 */
export const AVOID_STEPS = [0.6, 1.5, 3];
/** Verschieden: mindestens dieser Anteil der Dauer (ohne Anfang/Schluss) mit anderem Akkord. */
export const MIN_DIFFERENT = 0.1;

const EPS = 1e-9;
/**
 * Ein Durchgang im Querstand bzw. als kleine None über dem Grundton kostet wie eine Reibung (sonst setzte die Suche
 * E-Dur unter „C D E G E“ in A-Moll) – ab dieser Länge (Beats), kürzer nur auf der schweren Zählzeit.
 */
export const QUERSTAND_BEATS = 0.5;
const pcOf = (n: number) => ((n % 12) + 12) % 12;

const DOMINANTS: readonly Quality[] = ["7", "7#5", "7sus4"];

/** Stufe ohne Akkordart: „V7/ii“ → „V/ii“, „iiø7“ → „iiø“, „♭VIImaj7“ → „♭VII“, „subV7/V“ → „subV/V“. */
export function degreeOf(roman: string): string {
  return roman
    .split("/")
    .map((p) => p.replace(/\(maj7\)|maj13|maj9|maj7|7sus4|sus2|sus4|dim7|°7|ø7|\+maj7|\+7|13|11|9|7|6|\+/g, (m) =>
      m === "ø7" ? "ø" : m === "°7" ? "°" : "",
    ))
    .join("/");
}

interface Cand {
  chord: Chord;
  key: Key;
  id: string;
  degree: string;
  prior: number;
  analysis: ReturnType<typeof analyze>;
  /** Anfangsakkord: Grundton = Tonika, keine Dominantseptime (sus erlaubt). */
  tonic: boolean;
  /** Schlussakkord: Tonika als Dreiklang, Sext- oder Septakkord ohne Dominantseptime und ohne sus. */
  final: boolean;
}

const FINAL_QUALITIES: readonly Quality[] = ["maj", "m", "maj7", "m7", "6", "m6", "mMaj7"];

const vocabCache = new Map<string, Cand[]>();

/** Vorrat einer Stufe in einer Tonart (Dur-Vorrat bei großer Terz, sonst Moll), doppelte Akkorde mit der besseren Vorliebe. */
export function harmonyVocabulary(variant: HarmonyVariant, key: Key): readonly Cand[] {
  const id = `${variant}|${key.tonic}|${key.scale}`;
  const cached = vocabCache.get(id);
  if (cached) return cached;
  const rules = VARIANT_RULES[variant];
  const table = hasMajorThird(key.scale) ? rules.major : rules.minor;
  const byKey = new Map<string, Cand>();
  for (const [roman, prior] of Object.entries(table)) {
    const chord = parseRomanSpelled(roman, key);
    if (!chord) continue;
    const k = chordKey(chord);
    const old = byKey.get(k);
    if (old && old.prior <= prior) continue;
    const analysis = analyze(chord, key);
    const onTonic = pcOf(chroma(chord.root) - chroma(key.tonic)) === 0;
    const tonic = onTonic && !DOMINANTS.includes(chord.quality);
    byKey.set(k, {
      chord, key, id: k, degree: degreeOf(roman), prior, analysis, tonic, final: onTonic && FINAL_QUALITIES.includes(chord.quality),
    });
  }
  const out = [...byKey.values()];
  vocabCache.set(id, out);
  return out;
}

function contextCand(c: HarmonyContext): Cand {
  const analysis = analyze(c.chord, c.key);
  const onTonic = pcOf(chroma(c.chord.root) - chroma(c.key.tonic)) === 0;
  const tonic = onTonic && !DOMINANTS.includes(c.chord.quality);
  return {
    chord: c.chord, key: c.key, id: chordKey(c.chord), degree: degreeOf(analysis.roman), prior: 0, analysis, tonic,
    final: onTonic && FINAL_QUALITIES.includes(c.chord.quality),
  };
}

/** Übergangskosten a → b in der Stufe (Tonart je Akkord). */
function transition(a: Cand, b: Cand, rules: VariantRules): number {
  if (a.id === b.id) return REPEAT;
  let cost = ROOT_MOTION[pcOf(chroma(b.chord.root) - chroma(a.chord.root))];
  const target = a.analysis.target;
  if ((a.analysis.category === "secondary" || a.analysis.category === "tritoneSub") && target) {
    if (chroma(target.root) === chroma(b.chord.root)) cost += RESOLVED;
    else if (DOMINANTS.includes(a.chord.quality)) cost += UNRESOLVED;
  } else if (a.analysis.func === "D" && a.analysis.category === "diatonic") {
    if (b.analysis.func === "T") cost += DOMINANT_TO_TONIC;
    else if (b.analysis.func === "S") cost += DOMINANT_TO_SUB;
  }
  const aq = a.chord.quality;
  if ((aq === "m7" || aq === "m7b5") && DOMINANTS.includes(b.chord.quality) && pcOf(chroma(b.chord.root) - chroma(a.chord.root)) === 5) {
    cost += TWO_FIVE;
  }
  const moves = hasMajorThird(b.key.scale) ? rules.moves.major : rules.moves.minor;
  cost += moves[`${a.degree}>${b.degree}`] ?? 0;
  return cost;
}

// Melodie -----------------------------------------------------------------------------------------------------------

/**
 * Kosten der Melodie über einem Akkord ab `start`: Bewertung je klingendem Teil × Länge × Betonung.
 *
 * Nicht-Akkordton genau am Akkordanfang: ein Durchgang bzw. Nebenton, mit dem der Akkord einsetzt, klingt als Vorhalt
 * bzw. Reibung des neuen Akkords, nicht als Durchgang – er kostet in der Harmonisierung wie eine Spannung, liegt er im
 * Halbton gegen einen Akkordton (G über D-Dur, F♯ gegen G), wie eine Reibung. Ein über den Akkordwechsel gehaltener
 * Ton zählt dabei mit, wenn er im Halbton reibt (sonst setzte „je Zählzeit“ Akkorde unter lange Töne, gegen die sie
 * reiben – C gehalten über G, weil der gehaltene Teil auf einer leichten Zählzeit als „frei“ und damit fast kostenlos
 * galt).
 *
 * Durchgang im Halbton gegen einen Akkordton im Akkord: kostet mindestens wie eine Spannung
 * (sonst war der Durchgang G gegen G♯ über E-Dur billiger als die leitereigene Septime G über A-Moll); bildet er einen
 * Querstand gegen einen leiterfremden Akkordton (gleicher Stammton, chromatisch verschieden: G gegen G♯, C gegen C♯ –
 * nicht die kleine Sekunde zu einem anderen Stammton wie A über E-Dur in A-Moll; ebenso ein leiterfremder Melodieton
 * gegen einen leitereigenen Akkordton desselben Stammtons, G♯ über Em, `crossRelation`) oder eine kleine
 * None über dem Grundton (außer am Dominantseptakkord mit Dominantfunktion), kostet er wie eine Reibung, sobald er
 * mindestens ½ Beat klingt oder auf der schweren Zählzeit steht (`QUERSTAND_BEATS`) – E-Dur unter „C D E G E“ in A-Moll,
 * F♯-Dur unter „F♯ F♯ G A“ in D-Dur.
 *
 * Alterierte Spannung (♭9, ♯9, ♯11, ♭13 über einer Dominante): ist der Melodieton leiterfremd (`alteredClash`; in
 * Moll samt Leitton der harmonischen Molltonleiter) bzw. bildet er einen Querstand gegen einen Akkordton (♯9 G gegen
 * G♯ über E7 in A-Moll) und ist er länger als ½ Beat bzw. betont (Eins, schwere Zählzeit oder Akkordanfang – ohne
 * diese Schwelle verdrängte ein Achtel- bzw. 16tel-Durchgang F–E♭–D über G7 in C-Dur die Septime), kostet er je Stufe
 * `rules.altered` (wie eine Reibung außer in Jazzig); sonst – auch eine leitereigene Alteration (♭9 F bzw. ♭13 C über
 * E7 in A-Moll) – wie eine Spannung.
 *
 * Halbton unter der großen Terz: ein Nicht-Akkordton ab ½ Beat bzw. betont einen Halbton unter
 * der großen Terz (♯9 bzw. kleine gegen große Terz, unabhängig von der Schreibweise – G♯ über F-Dur in A-Moll) kostet
 * wie eine Reibung, außer in Jazzig über einem Dominantseptakkord (♯9 als Blues-/Jazzfarbe, `rules.sharpNineOnSeventh`).
 * Ein Halbton über der Terz (A über E-Dur) bleibt eine Spannung.
 *
 * Nur in den Kosten: die Markierung der Reibungen (`melodyFit`) und `frictions` zählen diese Töne nicht.
 */
function fitCost(
  fits: readonly MelodyFitAt[], rules: VariantRules, start: number, chord: Chord, key: Key,
): { cost: number; frictions: number } {
  let cost = 0;
  let frictions = 0;
  let pcs: number[] | null = null;
  let dominant: boolean | null = null;
  for (const f of fits) {
    let rate: number;
    // betont: auf der Eins bzw. der schweren Zählzeit oder am Akkordanfang
    const accented = f.accent === "strong" || f.accent === "downbeat" || Math.abs(f.start - start) < EPS;
    if (f.kind !== "chordTone" && (accented || f.beats >= QUERSTAND_BEATS - EPS) && belowMajorThird(f.pitch, chord, rules)) {
      rate = rules.fit.friction;
    } else if (f.kind === "passing") {
      pcs ??= chordPcs(chord);
      const p = pcOf(f.pitch);
      const semitone = pcs.some((q) => q === pcOf(p + 1) || q === pcOf(p - 1));
      if (Math.abs(f.start - start) < EPS) {
        rate = semitone ? rules.fit.friction : f.held ? rules.fit.passing : rules.fit.tension;
      } else if (semitone) {
        let clash = false;
        if (f.beats >= QUERSTAND_BEATS - EPS || f.accent === "strong") {
          clash = crossRelation(p, chord, key);
          if (!clash && pcOf(p - chroma(chord.root)) === 1) {
            dominant ??= DOMINANTS.includes(chord.quality) && analyze(chord, key).func === "D";
            clash = !dominant;
          }
        }
        rate = clash ? rules.fit.friction : Math.max(rules.fit.tension, rules.fit.passing);
      } else {
        rate = rules.fit.passing;
      }
    } else if (f.kind === "tension" && f.altered) {
      // ein Achtel- bzw. 16tel-Durchgang über V7 bleibt eine Spannung (länger als ½ Beat bzw. betont: wie eine Reibung)
      const long = f.beats > QUERSTAND_BEATS + EPS;
      rate = (accented || long) && alteredClash(pcOf(f.pitch), chord, key) ? rules.altered : rules.fit.tension;
    } else {
      rate = rules.fit[f.kind];
    }
    cost += rate * Math.max(0.25, f.beats) * MELODY_ACCENT_WEIGHT[f.accent];
    if (f.kind === "friction") frictions++;
  }
  return { cost, frictions };
}

const spelledCache = new Map<string, { pc: number; letter: string }[]>();
const letterCache = new Map<string, Map<number, string>>();

/** Akkordtöne (samt Slash-Bass) mit Tonklasse und Stammton (Schreibweise des Akkords). */
function spelledTones(chord: Chord): { pc: number; letter: string }[] {
  const id = chordKey(chord);
  let out = spelledCache.get(id);
  if (!out) {
    const names = chordNoteNames(chord);
    if (chord.bass) names.push(chord.bass);
    out = names.map((n) => ({ pc: chroma(n), letter: n.charAt(0) }));
    spelledCache.set(id, out);
  }
  return out;
}

/** Stammton je leitereigener Tonklasse (Schreibweise der Tonart). */
function scaleLetters(key: Key): Map<number, string> {
  const id = `${key.tonic}|${key.scale}`;
  let out = letterCache.get(id);
  if (!out) {
    out = new Map(scaleNotes(key).map((n) => [chroma(n), n.charAt(0)]));
    letterCache.set(id, out);
  }
  return out;
}

/** Melodieton einen Halbton unter der großen Terz des Akkords, außer der Ausnahme der Stufe. */
function belowMajorThird(pitch: number, chord: Chord, rules: VariantRules): boolean {
  if (pcOf(pitch - chroma(chord.root)) !== 3 || !QUALITIES[chord.quality].intervals.includes("3M")) return false;
  return !(rules.sharpNineOnSeventh && DOMINANTS.includes(chord.quality));
}

const keyPcsCache = new Map<string, ReadonlySet<number>>();

/** Tonklassen der Tonart für die Alterationen: die Tonleiter, ohne große Terz dazu der Leitton (harmonisch Moll). */
function keyPcs(key: Key): ReadonlySet<number> {
  const id = `${key.tonic}|${key.scale}`;
  let out = keyPcsCache.get(id);
  if (!out) {
    const set = new Set(scaleNotes(key).map((n) => chroma(n)));
    if (!hasMajorThird(key.scale)) set.add(pcOf(chroma(key.tonic) + 11));
    keyPcsCache.set(id, (out = set));
  }
  return out;
}

/**
 * Alterierte Spannung, die wie eine Reibung zählt: der Melodieton ist leiterfremd (A♭ über G7 in C-Dur) oder steht im
 * Querstand gegen einen Akkordton (G gegen G♯ über E7 in A-Moll). Bewusst so: leitereigene Alterationen (F über E7 in
 * A-Moll) bleiben Spannungen.
 */
function alteredClash(p: number, chord: Chord, key: Key): boolean {
  return !keyPcs(key).has(p) || crossRelation(p, chord, key);
}

const LETTERS = "CDEFGAB";
/**
 * Stufe (0 = Tonika) eines leiterfremden Tons nach seinem Abstand zur Tonika, wie die Tonart-Regel der Schreibweise
 * (`notation/melodySpelling`): Dur ♯1, ♭3, ♯4, ♭6, ♭7; Moll und Kirchentonarten mit kleiner Terz ♭2, ♯3, ♯4, ♯6, ♯7.
 */
const CHROMATIC_DEGREE: Record<"major" | "minor", Partial<Record<number, number>>> = {
  major: { 1: 0, 3: 2, 6: 3, 8: 5, 10: 6 },
  minor: { 1: 1, 4: 2, 6: 3, 9: 5, 11: 6 },
};

/** Stammton eines Melodietons in der Tonart: leitereigen nach der Tonleiter, leiterfremd nach der Tonart-Regel. */
function melodyLetter(p: number, key: Key): string | undefined {
  const own = scaleLetters(key).get(p);
  if (own) return own;
  const degree = CHROMATIC_DEGREE[hasMajorThird(key.scale) ? "major" : "minor"][pcOf(p - chroma(key.tonic))];
  return degree === undefined ? undefined : LETTERS[(LETTERS.indexOf(key.tonic.charAt(0)) + degree) % 7];
}

/**
 * Querstand: der Melodieton steht im Halbton gegen einen Akkordton desselben Stammtons, von
 * denen einer leiterfremd ist – leitereigene Melodie G gegen G♯ im Akkord (E-Dur in A-Moll), aber ebenso der
 * leiterfremde Leitton G♯ der Melodie gegen G im Akkord (Em unter „B G♯ E“ in A-Moll). Eine kleine Sekunde zu einem
 * anderen Stammton (A über E-Dur) ist kein Querstand. Lässt sich der Stammton eines leiterfremden Melodietons nicht
 * bestimmen, zählt jeder leiterfremde Akkordton im Halbtonabstand.
 */
function crossRelation(p: number, chord: Chord, key: Key): boolean {
  const letters = scaleLetters(key);
  const own = melodyLetter(p, key);
  const inScale = letters.has(p);
  return spelledTones(chord).some((t) => {
    if (t.pc !== pcOf(p + 1) && t.pc !== pcOf(p - 1)) return false;
    if (own === undefined) return !letters.has(t.pc);
    return own === t.letter && (!inScale || !letters.has(t.pc));
  });
}

/** Tonklassen des Akkords (Grundton, Intervalle, Bass). */
function chordPcs(chord: Chord): number[] {
  const root = chroma(chord.root);
  const out = chordIntervals(chord).map((iv) => pcOf(root + semitones(iv)));
  if (chord.bass) out.push(chroma(chord.bass));
  return out;
}

/** Noten, die [start, end) berühren, plus je ein Nachbar (Durchgang/Nebenton). */
function notesAround(notes: readonly FitNote[], start: number, end: number): FitNote[] {
  let lo = 0;
  while (lo < notes.length && notes[lo].start + notes[lo].beats <= start + EPS) lo++;
  let hi = lo;
  while (hi < notes.length && notes[hi].start < end - EPS) hi++;
  return notes.slice(Math.max(0, lo - 1), Math.min(notes.length, hi + 1));
}

// Optionen nach der Melodie (Jazzig) ---------------------------------------------------------------------------------

const TONE_EXTENSION: Partial<Record<MelodyTone, Extension>> = {
  b9: "b9", "9": "9", "#9": "#9", "11": "11", "#11": "#11", b13: "b13", "13": "13",
};
/** Akkordarten, an die Optionen angehängt werden (Septakkorde und Sextakkorde). */
const OPTION_QUALITIES: readonly Quality[] = ["7", "maj7", "m7", "m7b5", "6", "m6", "mMaj7"];

/**
 * Spannungen der Melodie auf betonter Zeit bzw. lange werden als Option an den Akkord geschrieben (C – D auf der Eins →
 * Cmaj9; Levine: die Melodie bestimmt die Optionen). Nur Optionen, die zur Akkordart passen.
 */
function melodyOptions(chord: Chord, fits: readonly MelodyFitAt[]): Extension[] {
  if (!OPTION_QUALITIES.includes(chord.quality)) return [];
  const own = new Set(QUALITIES[chord.quality].intervals);
  const out = new Set<Extension>();
  for (const f of fits) {
    if (f.kind !== "tension") continue;
    const weighty = f.accent === "downbeat" || f.accent === "strong" || f.beats > f.pulse + EPS;
    if (!weighty) continue;
    const ext = TONE_EXTENSION[f.tone];
    if (!ext || own.has(EXTENSIONS[ext])) continue;
    // 6 und 13 sind derselbe Ton: am Sextakkord keine 13
    if ((chord.quality === "6" || chord.quality === "m6") && ext === "13") continue;
    out.add(ext);
  }
  return sortExtensions([...out]);
}

// Zufall (Neu würfeln) ----------------------------------------------------------------------------------------------

/** Deterministisches Rauschen in [0, 1) aus Seed, Abschnitt und Kandidat (mulberry32 über einen Hash). */
function noiseOf(seed: number, unit: number, cand: number): number {
  let t = (Math.imul(seed, 0x9e3779b1) ^ Math.imul(unit + 1, 0x85ebca6b) ^ Math.imul(cand + 1, 0xc2b2ae35)) >>> 0;
  t = (t + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}

// Suche -------------------------------------------------------------------------------------------------------------

interface Span {
  from: number;
  to: number;
}

function spansOf(units: readonly HarmonyUnit[], free: boolean): Span[][] {
  // je Ende j die möglichen Anfänge i (Akkord aus den Abschnitten i … j−1)
  const ends: Span[][] = units.map(() => []);
  for (let i = 0; i < units.length; i++) {
    if (!free) {
      ends[i].push({ from: i, to: i + 1 });
      continue;
    }
    for (let j = i + 1; j <= units.length; j++) {
      const lastBar = units[j - 1].bar;
      if (lastBar - units[i].bar >= MAX_FREE_BARS && j > i + 1) break;
      if (j > i + 1 && units[j - 1].hard) break;
      ends[j - 1].push({ from: i, to: j });
    }
  }
  return ends;
}

/**
 * Wie viele Akkorde die Harmonisierung mindestens ergibt (fester Akkordwechsel: genau einer je Abschnitt; „frei“: die
 * wenigsten Akkorde, die die Grenzen erlauben – höchstens `MAX_FREE_BARS` Takte, nie über eine harte Grenze). Für die
 * Grenze der Elemente vor der Suche.
 */
export function minHarmonyChords(units: readonly HarmonyUnit[], free: boolean): number {
  if (!free) return units.length;
  // die erlaubten Spannen sind abwärts abgeschlossen (ein späterer Anfang mit demselben Ende ist auch erlaubt), also
  // ist „so lang wie möglich“ von vorn optimal
  const ends = spansOf(units, true);
  const longest = units.map(() => 0);
  ends.forEach((list, j) => list.forEach((sp) => (longest[sp.from] = Math.max(longest[sp.from], j + 1))));
  let count = 0;
  for (let i = 0; i < units.length; i = longest[i]) count++;
  return count;
}

function sameAll(a: readonly HarmonizedChord[], b: readonly HarmonizedChord[]): boolean {
  return a.length === b.length && a.every((c, i) => chordKey(c.chord) === chordKey(b[i].chord) && Math.abs(c.beats - b[i].beats) < EPS);
}

/** Anteil der Dauer, in dem a und b denselben Akkord haben (Vergleich über die Abschnitte). */
export function sameShare(a: readonly HarmonizedChord[], b: readonly HarmonizedChord[]): number {
  const total = a.reduce((s, c) => s + c.beats, 0);
  if (total <= EPS) return 1;
  let same = 0;
  for (const x of a) {
    for (const y of b) {
      const from = Math.max(x.start, y.start);
      const to = Math.min(x.start + x.beats, y.start + y.beats);
      if (to - from > EPS && chordKey(x.chord) === chordKey(y.chord)) same += to - from;
    }
  }
  return same / total;
}

/**
 * Zwischenspeicher über die Suchen einer Harmonisierung (der Abstand zu anderen Lösungen sucht bis zu viermal mit
 * denselben Abschnitten): Übergänge je Paar, Bewertung je Spanne × Kandidat.
 */
interface SearchMemo {
  trans: Map<Cand, Map<Cand, number>>;
  spans: Map<number, Map<Cand, { cost: number; frictions: number }>>;
  /** Betonung je Position (die Takt-Abbildung sucht sonst bei jedem Rücksprung vom Anfang). */
  beatAt: (beat: number) => MelodyBeat;
}

function search(input: HarmonizeInput, avoidWeight: number, memo: SearchMemo): Harmonization {
  const rules = VARIANT_RULES[input.variant];
  const units = input.units;
  const n = units.length;
  if (!n) return { chords: [], cost: 0 };
  const free = !!input.free;
  const seed = input.seed ?? 0;
  const work = input.work;
  const ends = spansOf(units, free);
  const cands = units.map((u) => harmonyVocabulary(input.variant, u.key));
  const prev = input.prev ? contextCand(input.prev) : null;
  const next = input.next ? contextCand(input.next) : null;
  const notes = input.notes;

  // Abstand zu anderen Lösungen: Akkord-Schlüssel je Zeitpunkt
  const first = units[0].start;
  const last = units[n - 1].start + units[n - 1].beats;
  // je Lösung nach Beginn sortiert (lückenlos), Schlüssel vorab – die Suche der überlappenden Akkorde per Halbierung
  const avoidSols = avoidWeight && input.avoid?.length
    ? input.avoid.map((sol) => sol.map((c) => ({ start: c.start, end: c.start + c.beats, id: chordKey(c.chord) })).sort((a, b) => a.start - b.start))
    : [];
  const avoidAt = (start: number, end: number, cand: Cand): number => {
    if (!avoidSols.length) return 0;
    if ((input.atStart && start <= first + EPS && cand.tonic) || (input.atEnd && end >= last - EPS && cand.final)) return 0;
    const id = cand.id;
    let beats = 0;
    for (const sol of avoidSols) {
      let lo = 0;
      let hi = sol.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sol[mid].end <= start + EPS) lo = mid + 1;
        else hi = mid;
      }
      for (let k = lo; k < sol.length && sol[k].start < end - EPS; k++) {
        const c = sol[k];
        const from = Math.max(start, c.start);
        const to = Math.min(end, c.end);
        if (to - from > EPS && c.id === id) beats += to - from;
      }
    }
    return beats * avoidWeight;
  };

  // Übergänge je Kandidatenpaar nur einmal rechnen (Laufzeit)
  const transMemo = memo.trans;
  const trans = (a: Cand, b: Cand): number => {
    let m = transMemo.get(a);
    if (!m) transMemo.set(a, (m = new Map()));
    let v = m.get(b);
    if (v === undefined) {
      m.set(b, (v = transition(a, b, rules)));
      if (work) work.transitions++;
    }
    return v;
  };

  // Bewertung einer Note über einem Kandidaten: liegt die Note ganz im Akkord (nicht an seinem Anfang), hängt sie
  // nicht an den Grenzen der Spanne und wird je Note × Kandidat einmal gerechnet; Randnoten je Spanne
  const inner = new Map<Cand, Float64Array>();
  const innerFr = new Map<Cand, Uint8Array>();
  const noteFits = (ni: number, start: number, end: number, cand: Cand) => {
    if (work) work.fits++;
    const a = Math.max(0, ni - 1);
    return melodyFitsOver(notes.slice(a, ni + 2), [{ start, beats: end - start, chord: cand.chord, key: cand.key }], memo.beatAt)
      .filter((f) => f.note === ni - a);
  };
  const spanFit = (lo: number, hi: number, start: number, end: number, cand: Cand): { cost: number; frictions: number } => {
    let cost = 0;
    let frictions = 0;
    let memo = inner.get(cand);
    let memoFr = innerFr.get(cand);
    for (let ni = lo; ni < hi; ni++) {
      const note = notes[ni];
      const isInner = note.start > start + EPS && note.start + note.beats <= end + EPS;
      if (isInner) {
        if (!memo || !memoFr) {
          inner.set(cand, (memo = new Float64Array(notes.length).fill(NaN)));
          innerFr.set(cand, (memoFr = new Uint8Array(notes.length)));
        }
        if (Number.isNaN(memo[ni])) {
          const f = fitCost(noteFits(ni, start, end, cand), rules, start, cand.chord, cand.key);
          memo[ni] = f.cost;
          memoFr[ni] = f.frictions;
        }
        cost += memo[ni];
        frictions += memoFr[ni];
      } else {
        const f = fitCost(noteFits(ni, start, end, cand), rules, start, cand.chord, cand.key);
        cost += f.cost;
        frictions += f.frictions;
      }
    }
    return { cost, frictions };
  };
  /** Noten, die [start, end) berühren (Indexbereich lo … hi−1). */
  const touching = (start: number, end: number): [number, number] => {
    let lo = 0;
    let hiB = notes.length;
    while (lo < hiB) {
      const mid = (lo + hiB) >> 1;
      if (notes[mid].start + notes[mid].beats <= start + EPS) lo = mid + 1;
      else hiB = mid;
    }
    // Noten sind nach Beginn sortiert und einstimmig, also auch nach Ende
    let hi = lo;
    while (hi < notes.length && notes[hi].start < end - EPS) hi++;
    return [lo, hi];
  };

  // best[j]: je Kandidat (als letzter Akkord, der beim Abschnitt j endet) die besten Kosten, sein Anfang und der
  // Vorgänger (Übergänge hängen nur am Kandidaten, nicht an seinem Anfang).
  type Cell = { cost: number; from: number; prev: Cand | null; frictions: number };
  const best: Map<Cand, Cell>[] = units.map(() => new Map());
  // Bester Weg in einen Kandidaten am Anfang i: hängt nur an i (nicht am Ende der Spanne) – einmal je Anfang
  const entries = new Map<number, { cost: number; from: Cand | null }[]>();
  const entryOf = (i: number) => {
    let e = entries.get(i);
    if (e) return e;
    const cells = [...best[i - 1]];
    e = cands[i].map((cand) => {
      let cost = Infinity;
      let from: Cand | null = null;
      for (const [pc, cell] of cells) {
        const v = cell.cost + trans(pc, cand);
        if (v < cost) {
          cost = v;
          from = pc;
        }
      }
      return { cost, from };
    });
    entries.set(i, e);
    return e;
  };
  for (let j = 0; j < n; j++) {
    for (const span of ends[j]) {
      const start = units[span.from].start;
      const end = units[j].start + units[j].beats;
      const [lo, hi] = touching(start, end);
      let rhythm = 0;
      if (free) {
        rhythm += span.from > 0 || prev ? CHANGE_AT[units[span.from].boundary] : 0;
        const crosses = units.slice(span.from + 1, span.to).some((u) => u.boundary === 3);
        if (units[span.from].boundary < 3 && crosses) rhythm += SYNCOPATED;
      }
      const before = span.from > 0 ? entryOf(span.from) : null;
      const spanKey = span.from * (n + 1) + span.to;
      const fitMemo = memo.spans.get(spanKey) ?? new Map<Cand, { cost: number; frictions: number }>();
      memo.spans.set(spanKey, fitMemo);
      cands[span.from].forEach((cand, k) => {
        let fits = fitMemo.get(cand);
        if (!fits) fitMemo.set(cand, (fits = spanFit(lo, hi, start, end, cand)));
        let own = fits.cost + cand.prior + rhythm + avoidAt(start, end, cand);
        if (seed) own += noiseOf(seed, span.from, k) * rules.noise;
        if (input.atEnd && j === n - 1 && !cand.final) own += rules.endOffTonic;
        if (next && j === n - 1) own += trans(cand, next);
        let cost: number;
        let from: Cand | null = null;
        if (!before) {
          cost = own + (prev ? trans(prev, cand) : input.atStart && !cand.tonic ? rules.startOffTonic : 0);
        } else {
          cost = before[k].cost + own;
          from = before[k].from;
        }
        const old = best[j].get(cand);
        if (!old || cost < old.cost) best[j].set(cand, { cost, from: span.from, prev: from, frictions: fits.frictions });
      });
    }
  }
  // Rückverfolgung
  let arg: Cand | null = null;
  let total = Infinity;
  for (const [cand, cell] of best[n - 1]) if (cell.cost < total) {
    total = cell.cost;
    arg = cand;
  }
  const out: HarmonizedChord[] = [];
  let j = n - 1;
  while (j >= 0 && arg) {
    const cell: Cell = best[j].get(arg)!;
    const start = units[cell.from].start;
    const end = units[j].start + units[j].beats;
    out.push({
      start, beats: end - start, chord: { ...arg.chord, extensions: [...arg.chord.extensions] }, key: arg.key,
      reason: {
        degree: arg.degree, kind: arg.analysis.kind, cadence: !!input.atEnd && j === n - 1 && arg.final, options: [],
        frictions: cell.frictions,
      },
    });
    arg = cell.prev;
    j = cell.from - 1;
  }
  out.reverse();
  if (rules.melodyOptions) {
    for (const h of out) {
      const notes = notesAround(input.notes, h.start, h.start + h.beats);
      const fits = melodyFitsOver(notes, [{ start: h.start, beats: h.beats, chord: h.chord, key: h.key }], memo.beatAt);
      const opts = melodyOptions(h.chord, fits);
      if (opts.length) {
        h.chord.extensions = sortExtensions([...h.chord.extensions, ...opts]);
        h.reason.options = opts;
      }
    }
  }
  return { chords: out, cost: total };
}

/**
 * Harmonisiert die Melodie über den Abschnitten in der Stufe. Mit `avoid` wird der Abstand zu den anderen Lösungen so
 * lange erhöht, bis sich das Ergebnis von jeder in mindestens `MIN_DIFFERENT` der Dauer unterscheidet (sonst bleibt die
 * verschiedenste gefundene Lösung).
 */
export function harmonize(input: HarmonizeInput): Harmonization {
  const beats = new Map<number, MelodyBeat>();
  const beatAt = (b: number): MelodyBeat => {
    let v = beats.get(b);
    if (!v) beats.set(b, (v = input.beatAt(b)));
    return v;
  };
  const memo: SearchMemo = { trans: new Map(), spans: new Map(), beatAt };
  const plain = search(input, 0, memo);
  if (!input.avoid?.length) return plain;
  const inner = (cs: readonly HarmonizedChord[]) =>
    cs.filter((c, i) => !(input.atStart && i === 0 && c.reason.degree.match(/^[iI]$/)) && !(input.atEnd && i === cs.length - 1 && c.reason.cadence));
  const differs = (h: Harmonization) =>
    input.avoid!.every((a) => {
      const own = inner(h.chords);
      return !own.length ? !sameAll(h.chords, a) : 1 - sameShare(own, a) >= MIN_DIFFERENT - EPS;
    });
  if (differs(plain)) return plain;
  let pick = plain;
  for (const w of AVOID_STEPS) {
    const h = search(input, w, memo);
    pick = h;
    if (differs(h)) return h;
  }
  return pick;
}

// Alternativen an einer Stelle ----------------------------------------------------------------------------------------

/**
 * Bewertung der Melodie bei den Alternativen: einheitlich mit den Gewichten dieser Stufe (sonst gewänne Jazzig mit
 * seinen billigen Spannungen jede Rangfolge).
 */
export const ALTERNATIVE_FIT: HarmonyVariant = "color";

export interface HarmonyAlternative {
  chord: Chord;
  /** Stufe, aus deren Vorrat der Akkord stammt (die ihn am liebsten hat). */
  variant: HarmonyVariant;
  cost: number;
  reason: HarmonyReason;
}

export interface AlternativesInput {
  notes: readonly FitNote[];
  /** Die Stelle (Anfang, Länge, Tonart). */
  start: number;
  beats: number;
  key: Key;
  beatAt: (beat: number) => MelodyBeat;
  prev?: HarmonyContext | null;
  next?: HarmonyContext | null;
  /** Der Akkord, der dort steht (fehlt in der Liste). */
  current?: Chord | null;
  /** Höchstzahl (Vorgabe 8). */
  limit?: number;
}

/**
 * Passende Ersatz-Akkorde für genau eine Stelle: der Vorrat aller Stufen. Je Akkord gilt die Stufe, die ihn am liebsten
 * hat (geringste Vorliebe, bei Gleichstand die vertrautere); bewertet wird die Melodie über alle Stufen einheitlich (mit
 * den Gewichten von „Farbig“, sonst gewänne Jazzig mit seinen billigen Spannungen jede Rangfolge), dazu
 * die Übergänge zu den Nachbarn und die Vorliebe in dieser Stufe; Akkorde mit Reibung entfallen. Aufsteigend nach
 * Kosten, der vorhandene Akkord nicht; Optionen der Melodie, wenn die Stufe sie schreibt (Jazzig).
 */
export function harmonyAlternatives(input: AlternativesInput): HarmonyAlternative[] {
  const notes = notesAround(input.notes, input.start, input.start + input.beats);
  const prev = input.prev ? contextCand(input.prev) : null;
  const next = input.next ? contextCand(input.next) : null;
  const own = input.current ? chordKey(input.current) : null;
  const fitRules = VARIANT_RULES[ALTERNATIVE_FIT];
  // je Akkord die Stufe mit der geringsten Vorliebe
  const home = new Map<string, { variant: HarmonyVariant; cand: Cand }>();
  for (const variant of HARMONY_VARIANTS) {
    for (const cand of harmonyVocabulary(variant, input.key)) {
      const old = home.get(cand.id);
      if (!old || cand.prior < old.cand.prior) home.set(cand.id, { variant, cand });
    }
  }
  const best = new Map<string, HarmonyAlternative>();
  for (const { variant, cand } of home.values()) {
    const rules = VARIANT_RULES[variant];
    const fits = melodyFitsOver(notes, [{ start: input.start, beats: input.beats, chord: cand.chord, key: cand.key }], input.beatAt);
    const fit = fitCost(fits, fitRules, input.start, cand.chord, cand.key);
    if (fit.frictions) continue;
    let chord: Chord = { ...cand.chord, extensions: [...cand.chord.extensions] };
    let options: Extension[] = [];
    if (rules.melodyOptions) {
      options = melodyOptions(chord, fits);
      if (options.length) chord = { ...chord, extensions: sortExtensions([...chord.extensions, ...options]) };
    }
    const id = chordKey(chord);
    if (id === own) continue;
    const cost = fit.cost + cand.prior + (prev ? transition(prev, cand, rules) : 0) + (next ? transition(cand, next, rules) : 0);
    const old = best.get(id);
    if (old && old.cost <= cost) continue;
    best.set(id, {
      chord, variant, cost,
      reason: { degree: cand.degree, kind: cand.analysis.kind, cadence: false, options, frictions: 0 },
    });
  }
  // höchstens zwei Akkorde je Grundton (sonst füllen C, Cmaj7, C6 … die Liste)
  const perRoot = new Map<number, number>();
  return [...best.values()]
    .sort((a, b) => a.cost - b.cost)
    .filter((a) => {
      const r = chroma(a.chord.root);
      const n = perRoot.get(r) ?? 0;
      perRoot.set(r, n + 1);
      return n < 2;
    })
    .slice(0, input.limit ?? 8);
}

/**
 * Interna der Suche – nur für den Test „DP = Brute Force“ (`store/harmonizeDp.test.ts`), der die Kosten jeder möglichen
 * Lösung unabhängig von der dynamischen Programmierung nachrechnet. Nicht in der App verwenden.
 */
export const HARMONIZE_INTERNALS = { contextCand, transition, fitCost, notesAround, noiseOf, spansOf };
