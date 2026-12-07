import {
  QUALITIES, chroma, detectionLabel, diatonicChords, leadStep, makeChord, spellPc, transpose, voiceChord, voiceLead,
  type Chord, type Detection, type Key, type LeadStyle,
} from "../theory";

/**
 * Umkehrung für Tastatur-Akkorde: fest (Q/W/E) oder Auto-Stimmführung. Neue Darstellung: Q/W/E wählen den Bass
 * (Akkordton), „auto“ = Grundton; die Oberstimmen führt immer der Stil des Projekts.
 */
export type InversionChoice = "auto" | 0 | 1 | 2;

/** Tastendruck, wie ihn der Aufrufer aus dem KeyboardEvent liest (event.code, damit Alt-Ziffern auf macOS gehen). */
export interface KeyInput {
  code: string;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
  ctrl?: boolean;
  /** Autorepeat: wird ignoriert (kein erneuter Anschlag). */
  repeat?: boolean;
  /** Fokus in Eingabe-/Auswahlfeld oder Dialog: Tastatur-Spiel inaktiv. */
  inField?: boolean;
}

export type KeyAction =
  /** Akkord in Grundstellung (Oktave 4); Lage über voiceKeyChord. `code` zum Loslassen beim keyup. */
  | { kind: "chord"; chord: Chord; degree: number; secondary: boolean; code: string }
  | { kind: "inversion"; inversion: InversionChoice }
  | { kind: "take" };

const INVERSION_KEYS: Record<string, 0 | 1 | 2> = { KeyQ: 0, KeyW: 1, KeyE: 2 };

/** Dieselbe Umkehrungs-Taste erneut → Auto-Stimmführung. */
export function nextInversion(current: InversionChoice, pressed: 0 | 1 | 2): InversionChoice {
  return current === pressed ? "auto" : pressed;
}

function degreeOf(code: string): number | null {
  const m = /^(?:Digit|Numpad)([1-7])$/.exec(code);
  return m ? Number(m[1]) : null;
}

/**
 * Belegung der Computer-Tastatur: 1–7 Stufe (Dreiklang bzw. Septakkord wie `sevenths`), Umschalt = andere Variante, Alt
 * = V7 auf die Stufe (Alt+1 = V7 der Tonika), Q/W/E = Umkehrung, R = Übernehmen. null: Taste gehört nicht dem
 * Tastatur-Spiel (bleibt für Leertaste, L, Entf, Enter, Cmd+Z usw.).
 */
export function keyAction(input: KeyInput, key: Key, sevenths: boolean, inversion: InversionChoice = "auto"): KeyAction | null {
  if (input.inField || input.repeat || input.meta || input.ctrl) return null;
  const degree = degreeOf(input.code);
  if (degree !== null) {
    const chords = diatonicChords(key, input.shift ? !sevenths : sevenths);
    const base = chords[degree - 1];
    if (!base) return null;
    if (input.alt) {
      // Schreibweise wie die Erkennung (spellPc): F♯7 in C, C♯7 in G; B♯7 in F♯-Dur → C7.
      const root = spellPc(chroma(transpose(base.root, "5P")), key, "7");
      return { kind: "chord", chord: makeChord(root, "7"), degree, secondary: true, code: input.code };
    }
    return { kind: "chord", chord: base, degree, secondary: false, code: input.code };
  }
  if (input.shift || input.alt) return null;
  if (input.code in INVERSION_KEYS) return { kind: "inversion", inversion: nextInversion(inversion, INVERSION_KEYS[input.code]) };
  if (input.code === "KeyR") return { kind: "take" };
  return null;
}

const TARGET_MEAN = 64;

/**
 * Lage eines Tastatur-Akkords: feste Umkehrung in der Oktave, deren Mitte E4 am nächsten liegt; Auto =
 * Stimmführung ab den zuletzt gespielten Tönen (ohne Vorgänger Grundstellung, Oktave 4).
 */
export function voiceKeyChord(chord: Chord, inversion: InversionChoice, previous: number[]): Chord {
  if (inversion === "auto") return previous.length ? voiceLead(previous, chord) : { ...chord, inversion: 0, octave: 4 };
  const inv = Math.min(inversion, QUALITIES[chord.quality].intervals.length - 1);
  let best: Chord = { ...chord, inversion: inv, octave: 4 };
  let bestDist = Infinity;
  for (const octave of [3, 4]) {
    const candidate = { ...chord, inversion: inv, octave };
    const notes = voiceChord(candidate);
    const dist = Math.abs(notes.reduce((s, n) => s + n, 0) / notes.length - TARGET_MEAN);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

/** Lage der Oberstimmen bei „Aus“ (keine Führung): wie Palette und Tastatur-Spiel in der alten Darstellung. */
const OFF_OCTAVE = 4;

/**
 * Lage eines Live-Akkords (Tastatur-Spiel, Akkord-Zone, Stufen-Pads, Pattern-Schalter) in der neuen Darstellung: Bass
 * getrennt – Q/W/E = Bass-Akkordton (Umkehrung), „auto“ = Grundton; die Oberstimmen führt `leadStep` im Stil des
 * Projekts vom zuletzt gespielten Akkord aus (ohne Vorgänger: beste Einzellage im Bereich des Stils). style null
 * („Aus“): Oberstimmen in Oktave 4, keine Führung. Keine Bass-Vorschläge. Die übrigen Felder der Stimmführung
 * (Anordnung, Bass-Oktave, Spitzenton, Festnageln) des übergebenen Akkords gelten nicht.
 */
export function voiceKeyChordSplit(
  chord: Chord, inversion: InversionChoice, previous: Chord | null, style: LeadStyle | null, key: Key | null = null,
): Chord {
  const { rotation: _r, upper: _u, bassOctave: _b, top: _t, pinned: _p, customNotes: _c, ...plain } = chord;
  const inv = inversion === "auto" ? 0 : Math.min(inversion, QUALITIES[chord.quality].intervals.length - 1);
  const base: Chord = { ...plain, inversion: inv, split: true };
  if (!style) return { ...base, octave: OFF_OCTAVE };
  // key = Arbeitstonart (Dominantfunktion wie in der Timeline)
  return leadStep(previous, base, style, key);
}


/**
 * Erkennung eines Tastatur-Akkords: der gewählte Akkord in der gespielten Lage (aus voiceKeyChord), ohne
 * Neudeutung der Töne (sonst würde z. B. Dm7 in 1. Umkehrung zu F6); Anzeige mit Bass der Umkehrung („Dm7/F“).
 */
export function keyDetection(voiced: Chord): Detection {
  return { chord: voiced, alternatives: [], label: { kind: "chord", symbol: detectionLabel(voiced) } };
}

/**
 * macOS liefert kein keyup für eine Ziffer, die losgelassen wird, während Cmd gedrückt ist: Cmd (gedrückt oder
 * losgelassen) und jede Taste mit Cmd lösen deshalb den Tastatur-Akkord.
 */
export function releasesKeyChord(e: { key: string; metaKey: boolean }): boolean {
  return e.key === "Meta" || e.metaKey;
}

/** Feldtypen, die keine Texteingabe sind (Fokus darauf blockiert das Tastatur-Spiel nicht). */
const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "range", "color", "button", "submit", "reset", "image", "file"]);

/**
 * Blockiert ein fokussiertes Element das Tastatur-Spiel? Nur Text-/Zahlenfelder, Auswahllisten, Textbereiche und
 * contenteditable (Dialoge prüft der Aufrufer); Checkboxen, Radios, Schieberegler und Knöpfe nicht.
 */
export function blocksKeyPlay(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "SELECT" || tag === "TEXTAREA") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUTS.has((el.type ?? "text").toLowerCase());
  return false;
}
