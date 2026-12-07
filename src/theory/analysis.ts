import { Interval } from "tonal";
import { QUALITIES, corePcs, makeChord, type Chord, type Quality } from "./chords";
import { diatonicChordsShared } from "./diatonic";
import { functionOf, type HarmonicFunction } from "./functions";
import { chroma, pcDistance, transpose } from "./notes";
import { getScale, hasMajorThird, keysEqual, scaleNotes, scalePcs, type Key } from "./scales";

export type Category = "diatonic" | "secondary" | "tritoneSub" | "neapolitan" | "borrowed" | "passingDim" | "chromatic";

/** Feinere Art für die Erklärung: die Kategorie plus zwei Unterarten (Dominante aus harmonisch Moll, chromatischer Mediant). */
export type AnalysisKind = Category | "harmonicMinorDominant" | "chromaticMediant";

export interface Analysis {
  roman: string;
  func: HarmonicFunction | null;
  category: Category;
  /** Feinere Art für die Erklärung (Kategorie plus zwei Unterarten); den Satz baut i18n. */
  kind: AnalysisKind;
  /** Auflösungsziel (Zwischendominante, Tritonus-Substitution, verminderter Durchgang). */
  target?: Chord;
  /** Dominante, die eine Tritonus-Substitution ersetzt. */
  replaces?: Chord;
  /** Skalen-ID, aus der ein geborgter Akkord stammt. */
  source?: string;
}

const ROMAN = ["I", "♭II", "II", "♭III", "III", "IV", "♭V", "V", "♭VI", "VI", "♭VII", "VII"];
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"];
const PERFECT_ACC: Record<string, string> = { P: "", d: "♭", dd: "♭♭", A: "♯", AA: "♯♯" };
const MAJOR_ACC: Record<string, string> = { M: "", m: "♭", d: "♭♭", A: "♯" };

const ROMAN_SUFFIX: Record<Quality, string> = {
  maj: "", m: "", dim: "°", aug: "+", sus2: "sus2", sus4: "sus4", "6": "6", m6: "6",
  "7": "7", maj7: "maj7", m7: "7", mMaj7: "(maj7)", m7b5: "ø7", dim7: "°7", "7sus4": "7sus4",
  "maj7#5": "+maj7", "7#5": "+7",
};

/** Stufenbezeichnung (z. B. "♯IV") aus einem Intervall wie "4A"; null, wenn nicht darstellbar. */
function degreeFromInterval(interval: string): string | null {
  let ivl = Interval.get(interval);
  if (ivl.empty) return null;
  if (ivl.dir < 0) {
    ivl = Interval.get(Interval.invert(ivl.name.replace(/^-/, "")));
    if (ivl.empty) return null;
  }
  const num = (((ivl.num - 1) % 7) + 7) % 7 + 1;
  const acc = [1, 4, 5].includes(num) ? PERFECT_ACC[ivl.q] : MAJOR_ACC[ivl.q];
  return acc === undefined ? null : acc + NUMERALS[num - 1];
}

/**
 * Römische Stufe. `degree` ist entweder ein Intervall zur Tonika (z. B. "4A", bevorzugt, erhält die
 * Schreibweise) oder ein Halbtonabstand (Fallback ohne Enharmonik-Information).
 */
export function romanNumeral(degree: string | number, quality: Quality): string {
  const fromInterval = typeof degree === "string" ? degreeFromInterval(degree) : null;
  const base = fromInterval ?? (typeof degree === "number" ? ROMAN[((degree % 12) + 12) % 12] : "?");
  const numeral = QUALITIES[quality].minorThird ? base.toLowerCase() : base;
  return numeral + ROMAN_SUFFIX[quality];
}

/**
 * Stufe eines Grundtons relativ zur Tonika. Leitereigene Tonklassen werden zuerst in die Schreibweise
 * der Tonart umgedeutet (Ab in E-Dur → G#); Doppelvorzeichen fallen auf die Halbtontabelle zurück.
 */
function romanFor(key: Key, root: string, quality: Quality): string {
  const pc = chroma(root);
  const spelled = scaleNotes(key).find((n) => chroma(n) === pc) ?? root;
  const interval = Interval.distance(key.tonic, spelled);
  const degree = degreeFromInterval(interval);
  const usable = degree && !degree.includes("♭♭") && !degree.includes("♯♯");
  return romanNumeral(usable ? interval : pcDistance(key.tonic, root), quality);
}

export function borrowSources(key: Key): string[] {
  return hasMajorThird(key.scale)
    ? ["minor", "mixolydian", "dorian", "harmonicMinor"]
    : ["harmonicMinor", "melodicMinor", "major", "dorian"];
}

function fitsPcs(c: Chord, pcs: ReadonlySet<number>): boolean {
  return corePcs(c).every((p) => pcs.has(p));
}

/** Liegen alle Grundtöne des Akkords (ohne Optionen) in der Tonart? */
export function fitsKey(c: Chord, key: Key): boolean {
  return fitsPcs(c, scalePcs(key));
}

const DOMINANT_QUALITIES: Quality[] = ["maj", "7"];
const TRITONE_SUB_TARGETS = [0, 2, 7];

const copyChord = (c: Chord): Chord => makeChord(c.root, c.quality);

/**
 * Ziel eines verminderten Durchgangs auf der Stufe targetSemis. In Moll-artigen Tonarten mit reiner Quinte
 * führt der Durchgang zur V auf die Dur-Dominante (harmonisch Moll), nicht auf die Moll-v.
 */
function passingTarget(targetSemis: number, key: Key, findDiatonicOn: (s: number) => Chord | undefined): Chord | undefined {
  const minorDominant = targetSemis === 7 && !hasMajorThird(key.scale) && getScale(key.scale).intervals.includes("5P");
  return minorDominant ? makeChord(transpose(key.tonic, "5P"), "maj") : findDiatonicOn(targetSemis);
}

// Kategorisierung nutzt nur die Grundqualität; Optionen (extensions) werden ignoriert.
export function analyze(chord: Chord, key: Key): Analysis {
  const semis = pcDistance(key.tonic, chord.root);
  const diatonicTriads = diatonicChordsShared(key, false);
  const findDiatonicOn = (s: number) =>
    diatonicTriads.find((d) => pcDistance(key.tonic, d.root) === s);
  const roman = (root: string, quality: Quality) => romanFor(key, root, quality);

  if (fitsKey(chord, key)) {
    const r = roman(chord.root, chord.quality);
    const func = functionOf(semis, key);
    return { roman: r, func, category: "diatonic", kind: "diatonic" };
  }

  const harmonicDominant =
    key.scale === "minor" &&
    ((semis === 7 && DOMINANT_QUALITIES.includes(chord.quality)) ||
      (semis === 11 && (chord.quality === "dim" || chord.quality === "dim7"))) &&
    fitsKey(chord, { tonic: key.tonic, scale: "harmonicMinor" });
  if (harmonicDominant) {
    const r = roman(chord.root, chord.quality);
    return { roman: r, func: "D", category: "diatonic", kind: "harmonicMinorDominant" };
  }

  if (semis === 1 && chord.quality === "maj") {
    return { roman: "N", func: "S", category: "neapolitan", kind: "neapolitan" };
  }

  if (DOMINANT_QUALITIES.includes(chord.quality)) {
    const targetSemis = (semis + 5) % 12;
    const target = findDiatonicOn(targetSemis);
    if (target && targetSemis !== 0 && !["dim", "aug"].includes(target.quality)) {
      const r = `V${chord.quality === "7" ? "7" : ""}/${roman(target.root, target.quality)}`;
      return {
        roman: r,
        func: "D",
        category: "secondary",
        kind: "secondary",
        target: copyChord(target),
      };
    }
  }

  if (chord.quality === "7") {
    const targetSemis = (semis + 11) % 12;
    const target = findDiatonicOn(targetSemis);
    const validTarget =
      target &&
      TRITONE_SUB_TARGETS.includes(targetSemis) &&
      (targetSemis === 0 || target.quality === "maj" || target.quality === "m");
    if (target && validTarget) {
      const r = targetSemis === 0 ? "subV7" : `subV7/${roman(target.root, target.quality)}`;
      const replaces = makeChord(transpose(target.root, "5P"), "7");
      return {
        roman: r,
        func: "D",
        category: "tritoneSub",
        kind: "tritoneSub",
        target: copyChord(target),
        replaces,
      };
    }
  }

  const isDimChord = chord.quality === "dim" || chord.quality === "dim7";
  const borrowedFrom = (sources: string[]): Analysis | null => {
    for (const source of sources) {
      if (source === key.scale || !fitsKey(chord, { tonic: key.tonic, scale: source })) continue;
      const r = roman(chord.root, chord.quality);
      const func = functionOf(semis, key);
      return { roman: r, func, category: "borrowed", kind: "borrowed", source };
    }
    return null;
  };

  // Verminderte Akkorde aus harmonisch Moll erst nach der Durchgangsprüfung: G♯°7 in C ist Durchgang zur vi,
  // E° in C (Mixolydisch) bleibt geborgt.
  const sources = borrowSources(key);
  const early = borrowedFrom(isDimChord ? sources.filter((s) => s !== "harmonicMinor") : sources);
  if (early) return early;

  // Ausnahme vii°(7): bleibt Dominante bzw. geborgt.
  if (isDimChord && semis !== 11) {
    const target = passingTarget((semis + 1) % 12, key, findDiatonicOn);
    if (target && target.quality !== "dim" && target.quality !== "aug") {
      const r = roman(chord.root, chord.quality);
      return {
        roman: r,
        func: "D",
        category: "passingDim",
        kind: "passingDim",
        target: copyChord(target),
      };
    }
  }

  const late = isDimChord && sources.includes("harmonicMinor") ? borrowedFrom(["harmonicMinor"]) : null;
  if (late) return late;

  const r = roman(chord.root, chord.quality);
  const mediant = [3, 4, 8, 9].includes(semis) && ["maj", "m"].includes(chord.quality);
  return {
    roman: r,
    func: null,
    category: "chromatic",
    kind: mediant ? "chromaticMediant" : "chromatic",
  };
}

/**
 * Doppeldeutung an einem Tonartwechsel: ist der Akkord auch in der vorigen Tonart leitereigen (`fitsKey`), wird er
 * in beiden gedeutet („vi in C-Dur = ii in G-Dur“); sonst bzw. bei gleicher Tonart null.
 */
export function pivotAnalysis(chord: Chord, prevKey: Key, key: Key): { before: Analysis; after: Analysis } | null {
  if (keysEqual(prevKey, key) || !fitsKey(chord, prevKey)) return null;
  return { before: analyze(chord, prevKey), after: analyze(chord, key) };
}
