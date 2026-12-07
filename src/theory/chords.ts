import { chroma, pretty, semitones, transpose } from "./notes";

export type Quality =
  | "maj" | "m" | "dim" | "aug" | "sus2" | "sus4" | "6" | "m6"
  | "7" | "maj7" | "m7" | "mMaj7" | "m7b5" | "dim7" | "7sus4" | "maj7#5" | "7#5";

export type Extension = "b9" | "9" | "#9" | "11" | "#11" | "b13" | "13" | "#13";

export type VoicingId = "close" | "drop2" | "drop3" | "shell" | "rootlessA" | "rootlessB" | "quartal" | "spread";

export interface Chord {
  root: string;
  quality: Quality;
  extensions: Extension[];
  inversion: number;
  bass?: string;
  voicing: VoicingId;
  octave: number;
  customNotes?: number[];
  /**
   * Neue Darstellung der Stimmführung: Bass als eigene Stimme unter dem vollständigen Voicing. Ohne Kennzeichen gilt
   * die alte Darstellung (die Umkehrung bestimmt den tiefsten Ton). Mit Kennzeichen ist `inversion` der Bass-Akkordton
   * (Nutzerwahl), ein Slash-Bass (`bass`) geht vor.
   */
  split?: true;
  /** Anordnung der Oberstimmen (nur mit `split`): Drehung bei Eng/Drop 2/Drop 3/Shell; sonst ohne Wirkung. */
  rotation?: number;
  /**
   * Gespeicherte Oberstimmen (nur mit `split`) als Halbtonabstände zum Grundton in `octave` (aufsteigend, der tiefste
   * 0–11): der vierstimmige Satz (Stil Klassisch, Voicing „Eng“, `fourPartValid`) bzw. die gespielten Oberstimmen eines
   * eingespielten Akkords (beliebiges Voicing, nur Akkordtöne; klingt exakt wie gespielt).
   * Ungültige Angaben (passen nicht zum Akkord, `upperValid`) fallen auf `rotation` zurück.
   */
  upper?: number[];
  /** Oktave des Basstons (nur mit `split`, Tonklassen-Oktave wie `octave`); ohne Angabe eine Oktave unter den Oberstimmen. */
  bassOctave?: number;
  /** Spitzenton-Vorgabe als Halbtonabstand des Akkord-/Optionstons zum Grundton (0–11), nicht als Tonhöhe. */
  top?: number;
  /** Festgenagelt: die Automatik verändert den Akkord nicht (Handeingriff, eingespielt, übernommener Vorschlag). */
  pinned?: true;
}

export interface QualityDef {
  intervals: string[];
  suffix: string;
  minorThird: boolean;
  isTriad: boolean;
}

export const QUALITIES: Record<Quality, QualityDef> = {
  maj: { intervals: ["1P", "3M", "5P"], suffix: "", minorThird: false, isTriad: true },
  m: { intervals: ["1P", "3m", "5P"], suffix: "m", minorThird: true, isTriad: true },
  dim: { intervals: ["1P", "3m", "5d"], suffix: "°", minorThird: true, isTriad: true },
  aug: { intervals: ["1P", "3M", "5A"], suffix: "+", minorThird: false, isTriad: true },
  sus2: { intervals: ["1P", "2M", "5P"], suffix: "sus2", minorThird: false, isTriad: true },
  sus4: { intervals: ["1P", "4P", "5P"], suffix: "sus4", minorThird: false, isTriad: true },
  "6": { intervals: ["1P", "3M", "5P", "6M"], suffix: "6", minorThird: false, isTriad: false },
  m6: { intervals: ["1P", "3m", "5P", "6M"], suffix: "m6", minorThird: true, isTriad: false },
  "7": { intervals: ["1P", "3M", "5P", "7m"], suffix: "7", minorThird: false, isTriad: false },
  maj7: { intervals: ["1P", "3M", "5P", "7M"], suffix: "maj7", minorThird: false, isTriad: false },
  m7: { intervals: ["1P", "3m", "5P", "7m"], suffix: "m7", minorThird: true, isTriad: false },
  mMaj7: { intervals: ["1P", "3m", "5P", "7M"], suffix: "m(maj7)", minorThird: true, isTriad: false },
  m7b5: { intervals: ["1P", "3m", "5d", "7m"], suffix: "m7♭5", minorThird: true, isTriad: false },
  dim7: { intervals: ["1P", "3m", "5d", "7d"], suffix: "°7", minorThird: true, isTriad: false },
  "7sus4": { intervals: ["1P", "4P", "5P", "7m"], suffix: "7sus4", minorThird: false, isTriad: false },
  "maj7#5": { intervals: ["1P", "3M", "5A", "7M"], suffix: "maj7♯5", minorThird: false, isTriad: false },
  "7#5": { intervals: ["1P", "3M", "5A", "7m"], suffix: "7♯5", minorThird: false, isTriad: false },
};

export const QUALITY_ORDER = Object.keys(QUALITIES) as Quality[];

export const EXTENSIONS: Record<Extension, string> = {
  b9: "9m", "9": "9M", "#9": "9A", "11": "11P", "#11": "11A", b13: "13m", "13": "13M", "#13": "13A",
};

export const EXTENSION_ORDER: Extension[] = ["b9", "9", "#9", "11", "#11", "b13", "13", "#13"];

export const VOICINGS: VoicingId[] = ["close", "drop2", "drop3", "shell", "rootlessA", "rootlessB", "quartal", "spread"];

/** Lagenbereich von `Chord.octave` (auch Grenze der Projektdatei). */
export const MIN_OCTAVE = 1;
export const MAX_OCTAVE = 7;

export function makeChord(root: string, quality: Quality, extra: Partial<Chord> = {}): Chord {
  return { root, quality, extensions: [], inversion: 0, voicing: "close", octave: 4, ...extra };
}

export function sortExtensions(exts: Extension[]): Extension[] {
  return EXTENSION_ORDER.filter((e) => exts.includes(e));
}

export function chordIntervals(c: Chord): string[] {
  return [...QUALITIES[c.quality].intervals, ...sortExtensions(c.extensions).map((e) => EXTENSIONS[e])];
}

export function chordNoteNames(c: Chord): string[] {
  return chordIntervals(c).map((i) => transpose(c.root, i));
}

export function corePcs(c: Pick<Chord, "root" | "quality">): number[] {
  const rootChroma = chroma(c.root);
  return QUALITIES[c.quality].intervals.map((i) => (rootChroma + semitones(i)) % 12);
}

const COLLAPSIBLE: Partial<Record<Quality, (top: string) => string>> = {
  "7": (t) => t,
  maj7: (t) => `maj${t}`,
  m7: (t) => `m${t}`,
  mMaj7: (t) => `m(maj${t})`,
  "7sus4": (t) => `${t}sus4`,
  m7b5: (t) => `m${t}♭5`,
  "7#5": (t) => `${t}♯5`,
  "maj7#5": (t) => `maj${t}♯5`,
};

function prettyExt(e: string): string {
  return e.replace("b", "♭").replace("#", "♯");
}

export function chordSymbol(c: Chord): string {
  const q = QUALITIES[c.quality];
  const exts = sortExtensions(c.extensions);
  const naturals: Extension[] = exts.filter((e) => e === "9" || e === "11" || e === "13");
  const collapse = COLLAPSIBLE[c.quality];
  const slash = c.bass ? `/${pretty(c.bass)}` : "";
  let body: string;
  if (q.isTriad) {
    body = exts.length ? `${q.suffix}(add${exts.map(prettyExt).join(",")})` : q.suffix;
  } else if (collapse) {
    // 7er-Familie: höchste natürliche Option ersetzt die 7, Alterationen folgen direkt
    const rest = naturals.length ? exts.filter((e) => !naturals.includes(e)) : exts;
    body = (naturals.length ? collapse(naturals[naturals.length - 1]) : q.suffix) + rest.map(prettyExt).join("");
  } else {
    // 6/m6 mit 9 → 6/9; sonstige Optionen (und alle bei °7) in Klammern
    const sixNine = (c.quality === "6" || c.quality === "m6") && exts.includes("9");
    const suffix = sixNine ? `${q.suffix}/9` : q.suffix;
    const rest = sixNine ? exts.filter((e) => e !== "9") : exts;
    body = rest.length ? `${suffix}(${rest.map(prettyExt).join(",")})` : suffix;
  }
  return pretty(c.root) + body + slash;
}

/**
 * Eindeutiger Schlüssel des Akkordsymbols: Grundton | Qualität | sortierte Optionen | Bass, z. B. `"C|7|9,13|"`.
 * `chordSymbol` ist mehrdeutig (C13 = 7+13 oder 7+9+13); Voicing, Lage, Umkehrung und eigene Töne zählen nicht.
 */
export function chordKey(c: Pick<Chord, "root" | "quality" | "extensions" | "bass">): string {
  return `${c.root}|${c.quality}|${sortExtensions(c.extensions).join(",")}|${c.bass ?? ""}`;
}
