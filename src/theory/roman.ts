import { analyze } from "./analysis";
import { makeChord, type Chord, type Extension, type Quality } from "./chords";
import { simpleName, simplifyDouble, transpose } from "./notes";
import { scaleNotes, type Key } from "./scales";

// Stufen beziehen sich immer auf die Dur-Tonleiter der Tonika.
const DEGREES: [string, string][] = [
  ["VII", "7M"], ["VI", "6M"], ["V", "5P"], ["IV", "4P"], ["III", "3M"], ["II", "2M"], ["I", "1P"],
];

interface SuffixDef {
  upper?: Quality;
  lower?: Quality;
  ext?: Extension;
}

// Längste Suffixe zuerst; "" am Ende.
const SUFFIXES: [string, SuffixDef][] = [
  ["(maj7)", { upper: "maj7", lower: "mMaj7" }],
  ["+maj7", { upper: "maj7#5" }],
  ["7sus4", { upper: "7sus4" }],
  ["maj13", { upper: "maj7", lower: "mMaj7", ext: "13" }],
  ["maj9", { upper: "maj7", lower: "mMaj7", ext: "9" }],
  ["maj7", { upper: "maj7", lower: "mMaj7" }],
  ["sus2", { upper: "sus2" }],
  ["sus4", { upper: "sus4" }],
  ["dim7", { upper: "dim7", lower: "dim7" }],
  ["dim", { upper: "dim", lower: "dim" }],
  ["°7", { upper: "dim7", lower: "dim7" }],
  ["o7", { lower: "dim7" }],
  ["ø7", { upper: "m7b5", lower: "m7b5" }],
  ["ø", { upper: "m7b5", lower: "m7b5" }],
  ["°", { upper: "dim", lower: "dim" }],
  ["o", { lower: "dim" }],
  ["+7", { upper: "7#5" }],
  ["+", { upper: "aug" }],
  ["13", { upper: "7", lower: "m7", ext: "13" }],
  ["11", { upper: "7", lower: "m7", ext: "11" }],
  ["9", { upper: "7", lower: "m7", ext: "9" }],
  ["7", { upper: "7", lower: "m7" }],
  ["6", { upper: "6", lower: "m6" }],
  ["", { upper: "maj", lower: "m" }],
];

const EXT_TOKENS: [string, Extension][] = [
  ["b13", "b13"], ["#11", "#11"], ["b9", "b9"], ["#9", "#9"], ["13", "13"], ["11", "11"], ["9", "9"],
];

/** Vereinheitlicht Vorzeichen (♭ → b, ♯ → #) und Leerraum. */
function normalize(text: string): string {
  return text.trim().replace(/♭/g, "b").replace(/♯/g, "#").replace(/\s+/g, "");
}

function alter(name: string, accidentals: string): string {
  let out = name;
  for (const a of accidentals) out = transpose(out, a === "b" ? "-1A" : "1A");
  return simplifyDouble(out);
}

/** Parst eine einzelne Stufe ohne „/“ relativ zur Tonika. */
function parseSingle(text: string, tonic: string): Chord | null {
  if (text === "N") return makeChord(alter(transpose(tonic, "2M"), "b"), "maj");
  if (text === "subV7") return makeChord(alter(transpose(tonic, "2M"), "b"), "7");

  const acc = /^[b#]*/.exec(text)![0];
  let rest = text.slice(acc.length);
  const degree = DEGREES.find(([n]) => rest.toUpperCase().startsWith(n));
  if (!degree) return null;
  const numeral = rest.slice(0, degree[0].length);
  const upper = numeral === degree[0];
  if (!upper && numeral !== degree[0].toLowerCase()) return null;
  rest = rest.slice(numeral.length);

  const suffix = SUFFIXES.find(([s]) => rest.startsWith(s))!;
  const quality = upper ? suffix[1].upper : suffix[1].lower;
  if (!quality) return null;
  rest = rest.slice(suffix[0].length);

  const extensions: Extension[] = suffix[1].ext ? [suffix[1].ext] : [];
  while (rest) {
    const token = EXT_TOKENS.find(([t]) => rest.startsWith(t));
    if (!token) return null;
    if (!extensions.includes(token[1])) extensions.push(token[1]);
    rest = rest.slice(token[0].length);
  }

  try {
    const root = alter(transpose(tonic, degree[1]), acc);
    return makeChord(root, quality, { extensions });
  } catch {
    return null;
  }
}

/**
 * Stufen-Notation → Akkord, z. B. "ii7", "♭VImaj7", "V7/ii", "subV7/V", "N", "iiø7", "V13".
 * Stufen beziehen sich auf die Dur-Tonleiter der Tonika (♭III in C = E♭), unabhängig vom Modus.
 * Ungültige Eingaben ergeben null.
 */
export function parseRoman(text: string, key: Key): Chord | null {
  const t = normalize(text);
  if (!t) return null;
  const slash = t.indexOf("/");
  if (slash < 0) return parseSingle(t, key.tonic);
  const target = parseRoman(t.slice(slash + 1), key);
  if (!target) return null;
  return parseSingle(t.slice(0, slash), target.root);
}

/** Akkord → Stufen-Notation relativ zur Tonart (wie in der Analyse). */
export function formatRoman(chord: Chord, key: Key): string {
  return analyze(chord, key).roman;
}

/**
 * parseRoman mit lesbarer Schreibweise: Leiterfremde Grundtöne F♭/C♭/E♯/B♯ werden einfach geschrieben
 * (F♭7 in D♭ → E7); leitereigene (C♭ in G♭) bleiben.
 */
export function parseRomanSpelled(text: string, key: Key): Chord | null {
  const c = parseRoman(text, key);
  return c && { ...c, root: simpleName(c.root, scaleNotes(key)) };
}
