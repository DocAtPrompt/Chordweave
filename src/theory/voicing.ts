import { EXTENSIONS, QUALITIES, sortExtensions, type Chord, type VoicingId } from "./chords";
import { bassPc, roleOf } from "./chordTones";
import { fourPartValid } from "./fourPart";
import { chroma, semitones } from "./notes";

export const INVERTIBLE_VOICINGS: VoicingId[] = ["close", "drop2", "drop3"];

const asc = (a: number, b: number) => a - b;

function invert(core: number[], inversion: number): number[] {
  const out = [...core];
  const n = Math.min(Math.max(inversion, 0), out.length - 1);
  for (let i = 0; i < n; i++) out[i] += 12;
  return out.sort(asc);
}

function dropVoice(notes: number[], fromTop: number): number[] {
  if (notes.length < 4) return notes;
  const out = [...notes];
  out[out.length - fromTop] -= 12;
  return out.sort(asc);
}

function quartal(pcs: number[]): number[] {
  const out = [pcs[0]];
  const remaining = pcs.slice(1);
  while (remaining.length) {
    const cur = out[out.length - 1];
    let bestIdx = 0;
    let bestInt = -1;
    let bestDist = Infinity;
    remaining.forEach((pc, idx) => {
      const int = ((pc - (cur % 12)) + 12) % 12 || 12;
      const dist = Math.abs(int - 5);
      if (dist < bestDist || (dist === bestDist && int > bestInt)) {
        bestDist = dist;
        bestInt = int;
        bestIdx = idx;
      }
    });
    out.push(cur + bestInt);
    remaining.splice(bestIdx, 1);
  }
  return out;
}

/** Umgekehrte Akkordtöne plus Optionen; alle Optionen werden gemeinsam oktaviert, bis die tiefste über dem höchsten Akkordton liegt. */
function invertWithExt(core: number[], inversion: number, ext: number[]): number[] {
  const inv = invert(core, inversion);
  if (!ext.length) return inv;
  const top = inv[inv.length - 1];
  const lowest = Math.min(...ext);
  const offset = lowest > top ? 0 : (Math.floor((top - lowest) / 12) + 1) * 12;
  return [...inv, ...ext.map((e) => e + offset)].sort(asc);
}

function shape(c: Chord, core: number[], ext: number[]): number[] {
  const nine = ext.find((s) => s >= 13 && s <= 15) ?? 14;
  const otherExt = ext.filter((s) => s !== nine);
  const seventh = core[3];
  switch (c.voicing) {
    case "close":
      return invertWithExt(core, c.inversion, ext);
    case "drop2":
      return dropVoice(invertWithExt(core, c.inversion, ext), 2);
    case "drop3":
      return dropVoice(invertWithExt(core, c.inversion, ext), 3);
    case "shell":
      return [core[0], core[1], core[3] ?? core[2], ...ext].sort(asc);
    // Dreiklänge (ohne 7): A = 3-5-9, B = 5-9-3 – jeweils ohne Grundton
    case "rootlessA":
      return (seventh === undefined
        ? [core[1], core[2], nine, ...otherExt]
        : [core[1], core[2], seventh, nine, ...otherExt]
      ).sort(asc);
    case "rootlessB":
      return (seventh === undefined
        ? [core[2], nine, core[1] + 12, ...otherExt.map((s) => s + 12)]
        : [seventh, nine, core[1] + 12, core[2] + 12, ...otherExt.map((s) => s + 12)]
      ).sort(asc);
    case "quartal":
      return quartal([...core, ...ext].map((s) => s % 12));
    case "spread":
      return [core[0] - 12, ...core.slice(2), core[1] + 12, ...ext].sort(asc);
  }
}

/** Tiefster Basston der neuen Darstellung (wie `MIN_BASS` der Patterns): darunter wird der Bass oktaviert. */
export const BASS_MIN = 28;

/** Voicings, deren Oberstimmen sich in der neuen Darstellung drehen lassen (Anordnung). */
export const ROTATABLE_VOICINGS: VoicingId[] = ["close", "drop2", "drop3", "shell"];

/** Zahl der Anordnungen der Oberstimmen (neue Darstellung): Akkordtöne bei Eng/Drop, drei bei Shell, sonst eine. */
export function rotationCount(c: Pick<Chord, "voicing" | "quality">): number {
  if (c.voicing === "shell") return 3;
  return INVERTIBLE_VOICINGS.includes(c.voicing) ? QUALITIES[c.quality].intervals.length : 1;
}

/** Tiefster Ton einer gesetzten Bass-Oktave (A0, tiefste Klaviertaste): darunter wird sie oktaviert. */
export const BASS_FLOOR = 21;

/**
 * Basston der neuen Darstellung, nie über dem tiefsten Oberstimmen-Ton (außer, er läge sonst unter BASS_FLOOR):
 * - ohne `bassOctave` (Standard) so hoch wie möglich, mindestens eine Oktave unter dem tiefsten Oberstimmen-Ton und
 *   nicht unter BASS_MIN (dort darf er näher am Akkord liegen – wie `bassNote` der Patterns);
 * - mit `bassOctave` in dieser Oktave, solange er unter dem tiefsten Oberstimmen-Ton liegt (sonst eine Oktave
 *   tiefer), nicht unter BASS_FLOOR. Den Abstand von einer Oktave halten die automatischen Schreiber (Engine,
 *   Lage-Regler) selbst ein; ein eingespielter Akkord behält so die gespielte Bass-Oktave, ein
 *   transponierter klingt um dieselben Halbtöne verschoben.
 */
export function placeBass(pc: number, bassOctave: number | undefined, lowestUpper: number): number {
  let b: number;
  if (bassOctave === undefined) {
    b = lowestUpper - 12;
    while (((b % 12) + 12) % 12 !== pc) b--;
    while (b < BASS_MIN) b += 12;
  } else {
    b = 12 * (bassOctave + 1) + pc;
    while (b >= lowestUpper) b -= 12;
    while (b < BASS_FLOOR) b += 12;
  }
  // nie über den Oberstimmen (sehr tiefe Lage, z. B. Drop 3 in Lage 2) – aber nie unter A0: in Lage 1
  // (Datei, Transponieren an MIN_OCTAVE) liegt der Bass dann über bzw. im Einklang mit dem tiefsten Oberton
  while (b > lowestUpper && b - 12 >= BASS_FLOOR) b -= 12;
  return b;
}

/** Höchstzahl gespeicherter Oberstimmen (`upper`) und größter Halbtonabstand zum Grundton (fünf Oktaven). */
export const MAX_UPPER_VOICES = 12;
export const MAX_UPPER_OFFSET = 60;

/**
 * Gültige gespeicherte Oberstimmen (`upper`): ganzzahlig, streng aufsteigend, der tiefste 0–11 über dem Grundton in
 * `octave`, höchstens MAX_UPPER_VOICES bzw. MAX_UPPER_OFFSET, im MIDI-Bereich, nur Akkordtöne (inkl. Optionen). Der
 * vierstimmige Satz (`fourPartValid`) ist ein Sonderfall; gespielte Oberstimmen gelten in jedem Voicing.
 */
export function upperValid(c: Chord, upper: readonly number[]): boolean {
  if (!upper.length || upper.length > MAX_UPPER_VOICES) return false;
  if (!upper.every((s) => Number.isInteger(s))) return false;
  if (upper[0] < 0 || upper[0] > 11 || upper[upper.length - 1] > MAX_UPPER_OFFSET) return false;
  for (let i = 1; i < upper.length; i++) if (upper[i] <= upper[i - 1]) return false;
  if (12 * (c.octave + 1) + chroma(c.root) + upper[upper.length - 1] > 127) return false;
  return upper.every((s) => roleOf(c, s) !== null);
}

/**
 * Gespielte Oberstimmen eines eingespielten Akkords: gültige `upper`, die kein vierstimmiger Satz sind. Sie
 * bleiben, bis eine Bearbeitung im Inspektor bzw. „Neu führen“ (mit Festgenagelten) das Modell anwendet.
 */
export function hasPlayedUpper(c: Chord): boolean {
  return !!c.upper && upperValid(c, c.upper) && !fourPartValid(c, c.upper);
}

/** Oberstimmen der neuen Darstellung (aufsteigend): gespeicherte (`upper`: Satz bzw. gespielt), sonst das Voicing in der Anordnung `rotation`. */
export function upperVoices(c: Chord): number[] {
  const base = 12 * (c.octave + 1) + chroma(c.root);
  if (c.upper && upperValid(c, c.upper)) return c.upper.map((s) => base + s);
  const core = QUALITIES[c.quality].intervals.map(semitones);
  const ext = sortExtensions(c.extensions).map((e) => semitones(EXTENSIONS[e]));
  const rot = Math.min(Math.max(Math.trunc(c.rotation ?? 0), 0), rotationCount(c) - 1);
  // „Weit“: der tiefe Grundton des Voicings ist hier die Bass-Stimme (kein doppelter tiefer Grundton).
  const shaped =
    c.voicing === "shell"
      ? invertWithExt([core[0], core[1], core[3] ?? core[2]], rot, ext)
      : c.voicing === "spread"
        ? shape(c, core, ext).slice(1)
        : shape({ ...c, inversion: rot }, core, ext);
  return shaped.map((s) => base + s);
}

/** Bass und Oberstimmen der neuen Darstellung (ohne eigene Töne). */
export function splitVoices(c: Chord): { bass: number; upper: number[] } {
  const upper = upperVoices(c);
  return { bass: placeBass(bassPc(c), c.bassOctave, upper[0]), upper };
}

export function voiceChord(c: Chord): number[] {
  if (c.customNotes?.length) return [...c.customNotes].sort(asc);
  if (c.split) {
    const { bass, upper } = splitVoices(c);
    return [bass, ...upper];
  }
  // `octave` bezieht sich auf die Tonklasse des Grundtons, nicht auf die Schreibweise (Cb4 → 71)
  const base = 12 * (c.octave + 1) + chroma(c.root);
  const core = QUALITIES[c.quality].intervals.map(semitones);
  const ext = sortExtensions(c.extensions).map((e) => semitones(EXTENSIONS[e]));
  const notes = shape(c, core, ext).map((s) => base + s);
  if (c.bass) {
    const bassPc = chroma(c.bass);
    if (notes[0] % 12 !== bassPc) {
      let b = notes[0] - 1;
      while (((b % 12) + 12) % 12 !== bassPc) b--;
      notes.unshift(b);
    }
  }
  return notes;
}

/**
 * Felder der neuen Darstellung passend zum Akkord (nach einem Wechsel von Qualität, Voicing oder Optionen; beim Lesen
 * der Projektdatei): `rotation` wird wie in `upperVoices` auf die vorhandenen Anordnungen begrenzt (0 entfällt), nicht
 * mehr gültige Oberstimmen (`upper`, `upperValid`) und ein Spitzenton, der kein Ton des Akkords ist, entfallen. Der Klang bleibt
 * dabei, wie `voiceChord` ihn liefert (der Klang übersteht so Speichern/Laden). Ohne Änderung derselbe Akkord.
 */
export function normalizeLeadFields(c: Chord): Chord {
  if (c.rotation === undefined && c.upper === undefined && c.top === undefined) return c;
  const out: Chord = { ...c };
  if (out.rotation !== undefined) {
    const rot = Math.min(Math.max(Math.trunc(Number.isFinite(out.rotation) ? out.rotation : 0), 0), rotationCount(out) - 1);
    if (rot > 0) out.rotation = rot;
    else delete out.rotation;
  }
  if (out.upper !== undefined && !upperValid(out, out.upper)) delete out.upper;
  if (out.top !== undefined && (!Number.isInteger(out.top) || out.top < 0 || out.top > 11 || roleOf(out, out.top) === null)) delete out.top;
  const same = out.rotation === c.rotation && out.upper === c.upper && out.top === c.top;
  return same ? c : out;
}
