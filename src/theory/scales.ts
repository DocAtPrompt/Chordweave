import { chroma, simpleName, transpose } from "./notes";

/** Gruppe in der Skalenauswahl (Name: i18n `scaleGroups.<id>`). */
export type ScaleGroup = "basic" | "harmonic" | "melodic" | "exotic";
export const SCALE_GROUPS: readonly ScaleGroup[] = ["basic", "harmonic", "melodic", "exotic"];

/** Skala; der Name kommt aus i18n (`scales.<id>`). */
export interface ScaleDef {
  id: string;
  group: ScaleGroup;
  intervals: string[];
}

export const SCALES: ScaleDef[] = [
  { id: "major", group: "basic", intervals: ["1P", "2M", "3M", "4P", "5P", "6M", "7M"] },
  { id: "minor", group: "basic", intervals: ["1P", "2M", "3m", "4P", "5P", "6m", "7m"] },
  { id: "dorian", group: "basic", intervals: ["1P", "2M", "3m", "4P", "5P", "6M", "7m"] },
  { id: "phrygian", group: "basic", intervals: ["1P", "2m", "3m", "4P", "5P", "6m", "7m"] },
  { id: "lydian", group: "basic", intervals: ["1P", "2M", "3M", "4A", "5P", "6M", "7M"] },
  { id: "mixolydian", group: "basic", intervals: ["1P", "2M", "3M", "4P", "5P", "6M", "7m"] },
  { id: "locrian", group: "basic", intervals: ["1P", "2m", "3m", "4P", "5d", "6m", "7m"] },
  { id: "harmonicMinor", group: "harmonic", intervals: ["1P", "2M", "3m", "4P", "5P", "6m", "7M"] },
  { id: "locrianNat6", group: "harmonic", intervals: ["1P", "2m", "3m", "4P", "5d", "6M", "7m"] },
  { id: "ionianSharp5", group: "harmonic", intervals: ["1P", "2M", "3M", "4P", "5A", "6M", "7M"] },
  { id: "dorianSharp4", group: "harmonic", intervals: ["1P", "2M", "3m", "4A", "5P", "6M", "7m"] },
  { id: "phrygianDominant", group: "harmonic", intervals: ["1P", "2m", "3M", "4P", "5P", "6m", "7m"] },
  { id: "lydianSharp2", group: "harmonic", intervals: ["1P", "2A", "3M", "4A", "5P", "6M", "7M"] },
  { id: "superLocrianBb7", group: "harmonic", intervals: ["1P", "2m", "3m", "4d", "5d", "6m", "7d"] },
  { id: "melodicMinor", group: "melodic", intervals: ["1P", "2M", "3m", "4P", "5P", "6M", "7M"] },
  { id: "dorianB2", group: "melodic", intervals: ["1P", "2m", "3m", "4P", "5P", "6M", "7m"] },
  { id: "lydianAugmented", group: "melodic", intervals: ["1P", "2M", "3M", "4A", "5A", "6M", "7M"] },
  { id: "lydianDominant", group: "melodic", intervals: ["1P", "2M", "3M", "4A", "5P", "6M", "7m"] },
  { id: "mixolydianB6", group: "melodic", intervals: ["1P", "2M", "3M", "4P", "5P", "6m", "7m"] },
  { id: "locrianNat2", group: "melodic", intervals: ["1P", "2M", "3m", "4P", "5d", "6m", "7m"] },
  { id: "altered", group: "melodic", intervals: ["1P", "2m", "3m", "4d", "5d", "6m", "7m"] },
  { id: "harmonicMajor", group: "exotic", intervals: ["1P", "2M", "3M", "4P", "5P", "6m", "7M"] },
  { id: "doubleHarmonic", group: "exotic", intervals: ["1P", "2m", "3M", "4P", "5P", "6m", "7M"] },
  { id: "hungarianMinor", group: "exotic", intervals: ["1P", "2M", "3m", "4A", "5P", "6m", "7M"] },
  { id: "wholeTone", group: "exotic", intervals: ["1P", "2M", "3M", "4A", "5A", "6A"] },
  { id: "diminishedHW", group: "exotic", intervals: ["1P", "2m", "3m", "3M", "4A", "5P", "6M", "7m"] },
  { id: "diminishedWH", group: "exotic", intervals: ["1P", "2M", "3m", "4P", "4A", "5A", "6M", "7M"] },
  { id: "hirajoshi", group: "exotic", intervals: ["1P", "2M", "3m", "5P", "6m"] },
];

export interface Key {
  tonic: string;
  scale: string;
}

export function getScale(id: string): ScaleDef {
  const s = SCALES.find((x) => x.id === id);
  if (!s) throw new Error(`Unbekannte Skala: ${id}`);
  return s;
}

export function scaleNotes(key: Key): string[] {
  return getScale(key.scale).intervals.map((i) => transpose(key.tonic, i));
}

const pcsCache = new Map<string, ReadonlySet<number>>();

export function scalePcs(key: Key): ReadonlySet<number> {
  const id = `${key.tonic}|${key.scale}`;
  let pcs = pcsCache.get(id);
  if (!pcs) {
    pcs = new Set(scaleNotes(key).map(chroma));
    pcsCache.set(id, pcs);
  }
  return pcs;
}

export function hasMajorThird(scaleId: string): boolean {
  return getScale(scaleId).intervals.includes("3M");
}

/** Grundtöne, die die App als Tonika führt (Tonart-Auswahl, Projektdatei). */
export const KEY_TONICS: readonly string[] = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

/**
 * Tonika in der Schreibweise der App: Tonname ohne Oktave (höchstens Doppelvorzeichen, Groß-/Kleinschreibung egal),
 * Doppelvorzeichen aufgelöst, F♭/C♭/E♯/B♯ einfach (F𝄫 → E♭, C♭ → B); sonst null.
 */
export function canonicalTonic(name: string): string | null {
  if (!/^[A-Ga-g](#{0,2}|b{0,2})$/.test(name)) return null;
  const out = simpleName(name.charAt(0).toUpperCase() + name.slice(1));
  return KEY_TONICS.includes(out) ? out : null;
}

const ENHARMONIC_TONIC: Record<string, string> = {
  "C#": "Db", Db: "C#", "D#": "Eb", Eb: "D#", "F#": "Gb", Gb: "F#", "G#": "Ab", Ab: "G#", "A#": "Bb", Bb: "A#",
};

const doubles = (key: Key) => scaleNotes(key).filter((n) => /##|bb/.test(n)).length;

/**
 * Wählt die enharmonische Schreibweise der Tonika, deren Skala weniger Doppelvorzeichen hat
 * (D♯-Dur → E♭-Dur, D♭-Moll → C♯-Moll); sonst bleibt die Tonart unverändert.
 */
export function normalizeKey(key: Key): Key {
  const alt = ENHARMONIC_TONIC[key.tonic];
  const own = doubles(key);
  if (!alt || own === 0) return { ...key };
  const other = { tonic: alt, scale: key.scale };
  return doubles(other) < own ? other : { ...key };
}

/**
 * Gleiche Tonart: gleiche Schreibweise der Tonika nach normalizeKey und gleiche Skala (C♯-Dur ≠ D♭-Dur,
 * D♯-Dur = E♭-Dur).
 */
export function keysEqual(a: Key, b: Key): boolean {
  if (a.scale !== b.scale) return false;
  if (a.tonic === b.tonic) return true;
  return normalizeKey(a).tonic === normalizeKey(b).tonic;
}
