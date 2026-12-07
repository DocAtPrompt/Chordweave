// Schreibweise der Melodietöne im Leadsheet „mit Melodie“, rein (nur theory/).
//
// Reihenfolge der Regeln für einen Melodieton:
// 1. Akkordton des klingenden Akkords → Schreibweise des Akkords (inkl. Optionen und Slash-Bass; G♯ über E7 in A-Moll).
// 2. Leitereigener Ton der notierten Tonart → Schreibweise der Tonart (`spellPc`; E♯ in F♯-Dur).
// 3. Leiterfremder Nicht-Akkordton:
//    a) Fortschreitung: geht die Melodie halbtonweise aufwärts zur nächsten Note, ♯ vom Stammton darunter
//       (F♯ → G in C); halbtonweise abwärts ♭ vom Stammton darüber (A♭ → G). Der Stammton richtet sich nach der
//       Schreibweise der nächsten Note (Regeln 1, 2, 3b für sie).
//    b) sonst die Tonart-Regel (Stufen relativ zur Tonika; Stammton = Tonika-Stammton + Stufe):
//
//       Halbtöne über der Tonika:   1     3     4     6     8     9     11
//       Dur (große Terz in der Skala, auch Mixolydisch, Lydisch …):
//                                   ♯1    ♭3    –     ♯4    ♭6    –     –      (C: C♯ E♭ F♯ A♭ B♭ mit 10 = ♭7)
//       Moll (kleine Terz, auch Dorisch, Phrygisch …):
//                                   ♭2    –     ♯3    ♯4    –     ♯6    ♯7     (A-Moll: B♭ C♯ D♯ F♯ G♯)
//
//       Dur: ♯1 (chromatischer Durchgang/Wechselton zur 2), ♭3 und ♭7 (Blue Notes, Mollvariante), ♯4 (Leitton zur
//       Dominante), ♭6 (Moll-Subdominante). Moll: ♭2 (Neapolitaner), ♯3 (Dur-Terz der Tonika, Picardie), ♯4
//       (Leitton zur Dominante), ♯6 und ♯7 (melodisches Moll aufwärts – die „natürliche“ große Sexte und der Leitton).
//       Die Tabelle gilt für alle 12 Stufen (`STEPS`), angewandt wird sie nur auf leiterfremde Töne; Skalen ohne
//       Terz zählen als Moll.
//    Ergäbe die Fortschreitung E♯, B♯, F♭ oder C♭, gilt die Tonart-Regel, außer sie verlangt denselben Namen: F♮ → F♯
//    in G-Dur bleibt F (nicht E♯), E♮ → E♭ in E♭-Dur bleibt E (nicht F♭); B♯ → C♯ in F♯-Moll (♯4) und
//    C♭ → B♭ in E♭-Dur (♭6) bleiben.
//    Ergäbe eine Regel ein Doppelvorzeichen (F𝄪 in F♯-Dur, B𝄫 als ♭ über A in A♭-Dur), wird enharmonisch einfach
//    geschrieben (G bzw. A).
import {
  chordNoteNames, chroma, displayChord, hasMajorThird, scalePcs, simplifyDouble, spellPc, type Chord, type Key,
} from "../theory";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const NATURAL = [0, 2, 4, 5, 7, 9, 11];

/** Stammton-Abstand (0–6) zur Tonika je Halbtonabstand – Dur bzw. Moll (s. Tabelle oben). */
const STEPS = {
  major: [0, 0, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6],
  minor: [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6],
} as const;

/** Schwer lesbare Namen: in der Fortschreitung nur, wenn die Tonart-Regel sie ohnehin verlangt. */
const ODD = new Set(["E#", "B#", "Fb", "Cb"]);

const pcOf = (n: number) => ((n % 12) + 12) % 12;

/** Ton auf dem Stammton `letter` (Index in LETTERS) mit Tonklasse pc; Doppelvorzeichen enharmonisch einfach. */
function onLetter(letter: number, pc: number): string {
  const li = ((letter % 7) + 7) % 7;
  let alter = pcOf(pc - NATURAL[li]);
  if (alter > 6) alter -= 12;
  const l = LETTERS[li];
  if (Math.abs(alter) > 2) return spellPc(pc, { tonic: "C", scale: "major" });
  return simplifyDouble(l + (alter > 0 ? "#".repeat(alter) : "b".repeat(-alter)));
}

const letterIndex = (name: string) => LETTERS.indexOf(name[0] as (typeof LETTERS)[number]);

/** Ort eines Melodietons: notierte Tonart und klingender Akkord (null/fehlend = N.C. bzw. keiner). */
export interface SpellPlace {
  key: Key;
  chord?: Chord | null;
}

/** Schreibweise als Akkordton (wie die Klaviersystem-Schreibweise in `staff.ts`); null, wenn kein Akkordton. */
function chordToneName(pc: number, chord?: Chord | null): string | null {
  if (!chord) return null;
  const shown = displayChord(chord);
  const names = [...chordNoteNames(shown), ...(shown.bass ? [shown.bass] : [])].map(simplifyDouble);
  return names.find((n) => chroma(n) === pc) ?? null;
}

/** Tonart-Regel für leiterfremde Töne (Regel 3b). */
export function tonalSpelling(pc: number, key: Key): string {
  const steps = hasMajorThird(key.scale) ? STEPS.major : STEPS.minor;
  const rel = pcOf(pc - chroma(key.tonic));
  return onLetter(letterIndex(key.tonic) + steps[rel], pc);
}

/** Schreibweise ohne Blick auf die nächste Note (Regeln 1, 2, 3b). */
function plainName(pitch: number, at: SpellPlace): string {
  const pc = pcOf(pitch);
  return chordToneName(pc, at.chord) ?? (scalePcs(at.key).has(pc) ? spellPc(pc, at.key) : tonalSpelling(pc, at.key));
}

/**
 * Tonname (ohne Oktave, z. B. „F#“) eines Melodietons nach den Regeln oben. `next`: die nächste Note der Melodie
 * (mit Tonart und Akkord an ihrem Beginn) bzw. keine.
 */
export function melodyNoteName(pitch: number, at: SpellPlace, next?: { pitch: number } & SpellPlace): string {
  const pc = pcOf(pitch);
  const asChord = chordToneName(pc, at.chord);
  if (asChord) return asChord;
  if (scalePcs(at.key).has(pc)) return spellPc(pc, at.key);
  const tonal = tonalSpelling(pc, at.key);
  if (next && Math.abs(next.pitch - pitch) === 1) {
    const target = letterIndex(plainName(next.pitch, next));
    const name = onLetter(next.pitch > pitch ? target - 1 : target + 1, pc);
    return ODD.has(name) ? tonal : name;
  }
  return tonal;
}
