import {
  chordNoteNames, chroma, displayChord, scaleNotes, simplifyDouble, spellPc, transpose, type Chord, type Key,
} from "../theory";

/** Vorzeichen in VexFlow-Schreibweise ("n" = Auflösungszeichen). */
export type Accidental = "b" | "#" | "bb" | "##" | "n";
export type Letter = "C" | "D" | "E" | "F" | "G" | "A" | "B";

export interface StaffNote {
  midi: number;
  /** Tonname mit Schreibweise, ohne Oktave ("Eb"). */
  name: string;
  letter: Letter;
  /** Alteration in Halbtönen (−2 … 2). */
  alter: number;
  /** Oktave der Notenposition: C♭5 = MIDI 71, B♯3 = MIDI 60. */
  octave: number;
  /** VexFlow-Schlüssel, z. B. "eb/4". */
  vexKey: string;
  /** Vorzeichen ohne Tonart-Vorzeichnung (Inspektor): jede alterierte Note trägt ihr Vorzeichen. */
  accidental: Accidental | null;
  /** Vorzeichen relativ zu keySignature(key) (Leadsheet); ohne Vorzeichnung wie `accidental`. */
  keyAccidental: Accidental | null;
}

/** Ein Akkord im Klaviersystem; beide Listen tief → hoch. */
export interface StaffChord {
  treble: StaffNote[];
  bass: StaffNote[];
}

export interface KeySignature {
  /** VexFlow-Tonartname der zugehörigen Durtonleiter ("Bb", "F#", "C"). */
  vexKey: string;
  /** Anzahl der Vorzeichen: positiv = Kreuze, negativ = Bes. */
  count: number;
  /** Vorzeichen in Notationsreihenfolge, z. B. ["Bb", "Eb"]. */
  accidentals: string[];
}

/** Grenze zwischen Bass- und Violinschlüssel: ab dem mittleren C (MIDI 60) oben. */
export const MIDDLE_C = 60;

const LETTER_SEMIS: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACC_OF_ALTER: Record<number, Accidental> = { [-2]: "bb", [-1]: "b", 0: "n", 1: "#", 2: "##" };

/** Abstand der Tonika zur Tonika der zugehörigen Durtonleiter (nur diese Skalen haben eine Vorzeichnung). */
const PARENT_MAJOR: Record<string, string> = {
  major: "1P", minor: "3m", dorian: "-2M", phrygian: "-3M", lydian: "-4P", mixolydian: "4P", locrian: "2m",
};
/** Durtonarten, die VexFlow als Vorzeichnung kennt (höchstens sieben Vorzeichen). */
const SIGNATURE_MAJORS = ["C", "G", "D", "A", "E", "B", "F#", "C#", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"];
const SHARP_ORDER: Letter[] = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER: Letter[] = ["B", "E", "A", "D", "G", "C", "F"];

function alterOf(name: string): number {
  const acc = name.slice(1);
  return acc.startsWith("#") ? acc.length : -acc.length;
}

/**
 * Tonika der zugehörigen Durtonleiter (Dur, Moll, Kirchentonarten; auch mit mehr als sieben Vorzeichen, z. B. „G#“
 * für E♯-Moll); andere Skalen → null.
 */
export function parentMajor(key: Key): string | null {
  const step = PARENT_MAJOR[key.scale];
  if (!step) return null;
  return step === "1P" ? key.tonic : transpose(key.tonic, step);
}

/**
 * Tonart-Vorzeichnung: Dur, Moll und Kirchentonarten → Vorzeichen der zugehörigen Durtonleiter;
 * andere Skalen (und Durtonleitern mit mehr als sieben Vorzeichen) → null, die Vorzeichen stehen dann an den Noten.
 */
export function keySignature(key: Key): KeySignature | null {
  const major = parentMajor(key);
  if (!major || !SIGNATURE_MAJORS.includes(major)) return null;
  const altered = new Map(scaleNotes({ tonic: major, scale: "major" }).map((n) => [n[0] as Letter, alterOf(n)]));
  const sharps = SHARP_ORDER.filter((l) => altered.get(l) === 1);
  const flats = FLAT_ORDER.filter((l) => altered.get(l) === -1);
  return {
    vexKey: major,
    count: sharps.length - flats.length,
    accidentals: [...sharps.map((l) => `${l}#`), ...flats.map((l) => `${l}b`)],
  };
}

/** Alteration je Stammton laut Vorzeichnung (ohne Vorzeichnung: alles 0). */
function signatureAlters(sig: KeySignature | null): (letter: Letter) => number {
  const map = new Map((sig?.accidentals ?? []).map((a) => [a[0] as Letter, alterOf(a)]));
  return (letter) => map.get(letter) ?? 0;
}

/**
 * Tonnamen für die Tonklassen: zuerst die Töne des angezeigten Akkords (inkl. Optionen und Slash-Bass, wie die
 * Ampel-Erklärung in input/fit.ts), sonst die Schreibweise der Tonart (spellPc). Doppelvorzeichen werden vereinfacht.
 */
function namer(key: Key, chord?: Chord): (pc: number) => string {
  const shown = chord ? displayChord(chord) : null;
  const names = shown ? [...chordNoteNames(shown), ...(shown.bass ? [shown.bass] : [])].map(simplifyDouble) : [];
  return (pc) => names.find((n) => chroma(n) === pc) ?? spellPc(pc, key);
}

function staffNote(midi: number, name: string): StaffNote {
  const letter = name[0] as Letter;
  const alter = alterOf(name);
  const octave = Math.floor((midi - LETTER_SEMIS[letter] - alter) / 12) - 1;
  return {
    midi, name, letter, alter, octave,
    vexKey: `${name.toLowerCase()}/${octave}`,
    accidental: null,
    keyAccidental: null,
  };
}

/**
 * Einzelne Note mit vorgegebener Schreibweise (Melodie im Leadsheet, `melodySpelling`): `accidental` ohne
 * Vorzeichnung; `keyAccidental` setzt `barAccidentals` für den Takt.
 */
export function namedStaffNote(midi: number, name: string): StaffNote {
  const n = staffNote(midi, name);
  return { ...n, accidental: n.alter ? ACC_OF_ALTER[n.alter] : null };
}

/**
 * Setzt Vorzeichen für eine Folge von Akkorden in einem Takt (je System getrennt): Ein Vorzeichen gilt für dieselbe
 * Notenposition bis zum Taktende; abweichende Töne bekommen ihr Vorzeichen bzw. „n“. Übergebundene Akkorde zeigen
 * keine Vorzeichen und ändern den Zustand nicht. Stehen auf einer Position im selben Akkord verschiedene
 * Alterationen, tragen alle ihr Vorzeichen.
 */
function mark(chords: StaffNote[][], base: (l: Letter) => number, tied: boolean[]): (Accidental | null)[][] {
  const state = new Map<string, number>();
  return chords.map((notes, i) => {
    if (tied[i]) return notes.map(() => null);
    const pos = (n: StaffNote) => `${n.letter}${n.octave}`;
    const alters = new Map<string, Set<number>>();
    for (const n of notes) alters.set(pos(n), (alters.get(pos(n)) ?? new Set()).add(n.alter));
    return notes.map((n) => {
      const p = pos(n);
      const current = state.get(p) ?? base(n.letter);
      const clash = alters.get(p)!.size > 1;
      state.set(p, n.alter);
      return clash || n.alter !== current ? ACC_OF_ALTER[n.alter] : null;
    });
  });
}

function withAccidentals(
  chords: StaffChord[], field: "accidental" | "keyAccidental", base: (l: Letter) => number, tied: boolean[],
): StaffChord[] {
  const staff = (clef: "treble" | "bass") => {
    const marks = mark(chords.map((c) => c[clef]), base, tied);
    return chords.map((c, i) => c[clef].map((n, j) => ({ ...n, [field]: marks[i][j] })));
  };
  const treble = staff("treble");
  const bass = staff("bass");
  return chords.map((_, i) => ({ treble: treble[i], bass: bass[i] }));
}

/**
 * Verteilt MIDI-Töne aufs Klaviersystem (Violinschlüssel ab dem mittleren C, darunter Bassschlüssel) in der
 * Schreibweise des Akkords bzw. der Tonart; doppelte Tonhöhen zählen einmal. `accidental`: ohne Vorzeichnung (Inspektor); `keyAccidental`: relativ
 * zur Vorzeichnung der Tonart, dieser Akkord allein (für mehrere Akkorde in einem Takt: barAccidentals).
 */
export function staffChord(notes: number[], key: Key, chord?: Chord): StaffChord {
  const name = namer(key, chord);
  // Doppelte Tonhöhen (manche Voicings, z. B. Drop 3 bei vielen Tönen) nur einmal: sonst doppelte Notenköpfe.
  const all = [...new Set(notes)].sort((a, b) => a - b).map((m) => staffNote(m, name(((m % 12) + 12) % 12)));
  const raw: StaffChord = { treble: all.filter((n) => n.midi >= MIDDLE_C), bass: all.filter((n) => n.midi < MIDDLE_C) };
  const [explicit] = withAccidentals([raw], "accidental", () => 0, [false]);
  return barAccidentals([explicit], key)[0];
}

/**
 * Vorzeichen relativ zur Vorzeichnung für die Akkorde eines Takts (in zeitlicher Reihenfolge). `tied[i]`: Akkord i
 * ist an den vorigen übergebunden (Fortsetzung, auch über die Taktgrenze) – dann ohne Vorzeichen. Setzt nur
 * `keyAccidental`; die Eingabe bleibt unverändert.
 */
export function barAccidentals(chords: StaffChord[], key: Key, tied: boolean[] = []): StaffChord[] {
  return withAccidentals(chords, "keyAccidental", signatureAlters(keySignature(key)), tied);
}
