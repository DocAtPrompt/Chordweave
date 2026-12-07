import { Interval } from "tonal";
import { MAX_OCTAVE, MIN_OCTAVE, chordNoteNames, type Chord } from "./chords";
import { spellPc } from "./detect";
import { chroma, simpleName, transpose } from "./notes";
import { normalizeKey, scaleNotes, type Key } from "./scales";
import { BASS_FLOOR, splitVoices } from "./voicing";

/** Tiefste bzw. höchste MIDI-Note eigener Töne (Grenzen der Projektdatei). */
export const MIN_MIDI = 0;
export const MAX_MIDI = 127;

/** Kürzester Weg einer Transposition: −6 … +6 Halbtöne (±6 behält die Richtung; +7 → −5). */
export function effectiveSemis(semis: number): number {
  const r = ((Math.round(semis) % 12) + 12) % 12;
  if (r === 6) return semis < 0 ? -6 : 6;
  return r > 6 ? r - 12 : r;
}

const INTERVALS = ["1P", "2m", "2M", "3m", "3M", "4P", "4A"];

/** Intervall zu einem kürzesten Halbtonschritt (−6 … +6), z. B. −2 → "-2M". */
function intervalOf(eff: number): string {
  const i = INTERVALS[Math.abs(eff)];
  return eff < 0 ? `-${i}` : i;
}

const ENHARMONIC: Record<string, string> = {
  "C#": "Db", Db: "C#", "D#": "Eb", Eb: "D#", "F#": "Gb", Gb: "F#", "G#": "Ab", Ab: "G#", "A#": "Bb", Bb: "A#",
};

const accidentals = (key: Key) => scaleNotes(key).reduce((n, x) => n + x.length - 1, 0);

/**
 * Tonart um Halbtöne (kürzester Weg) verschoben: Tonika per Intervall, dann die enharmonische Schreibweise mit
 * weniger Vorzeichen in der Tonleiter (C-Dur + 1 → D♭-Dur, A-Moll + 4 → C♯-Moll; Gleichstand → per Intervall),
 * zuletzt normalizeKey.
 */
export function transposeKey(key: Key, semis: number): Key {
  const eff = effectiveSemis(semis);
  if (eff === 0) return { ...key };
  const first = simpleName(transpose(key.tonic, intervalOf(eff)));
  const own = { tonic: first, scale: key.scale };
  const alt = ENHARMONIC[first] ? { tonic: ENHARMONIC[first], scale: key.scale } : null;
  return normalizeKey(alt && accidentals(alt) < accidentals(own) ? alt : own);
}

const pcOf = (n: number) => ((n % 12) + 12) % 12;
const DOUBLE = /##|bb/;

/**
 * Schreibweise nach Stufe: der Ton name (in fromKey) im gleichen Abstand zur Tonika von key; null bei
 * Doppelvorzeichen. Zuerst die eigene Schreibweise des Tons (A♭ in C Ionisch ♯5 bleibt ♭VI → in E C, nicht B♯),
 * dann die der Tonleiter (leitereigene Tonklasse anders geschrieben). Ein leiterfremder Ton im übermäßigen bzw.
 * verminderten Abstand zur Tonika (A in D♭-Dur = ♯V) hat keine sinnvolle Stufe – sonst würde Hin- und
 * Zurücktransponieren ♭VI zu ♯V umschreiben (C-Dur A♭ → D♭-Dur A → C-Dur G♯).
 */
function spellByDegree(name: string, fromKey: Key, key: Key): string | null {
  const scale = scaleNotes(fromKey);
  const inScale = scale.find((n) => chroma(n) === chroma(name));
  for (const spelled of inScale && inScale !== name ? [name, inScale] : [name]) {
    const interval = Interval.distance(fromKey.tonic, spelled);
    if (!interval) continue;
    if (!scale.includes(spelled) && /[Ad]/.test(Interval.get(interval).q ?? "")) continue;
    const out = tryTranspose(key.tonic, interval);
    if (out && !DOUBLE.test(out) && chroma(out) === pcOf(chroma(key.tonic) + chroma(spelled) - chroma(fromKey.tonic))) return out;
  }
  return null;
}

function tryTranspose(name: string, interval: string): string | null {
  try {
    return transpose(name, interval);
  } catch {
    return null;
  }
}

/**
 * Akkord um Halbtöne (kürzester Weg, ±6) verschoben. Grundton und Slash-Bass in der Schreibweise der Tonart key
 * (der nach dem Transponieren geltenden; `spellPc`, ohne Doppelvorzeichen; ein Bass, der Akkordton ist, wie im
 * Akkord). Qualität, Optionen, Umkehrung und Voicing bleiben; die Lage folgt dem Grundton (höchstens ±6 Halbtöne,
 * im Lagenbereich 1–7 sonst eine Oktave zurück). Eigene Töne werden um dieselben Halbtöne verschoben (außerhalb
 * 0–127 eine Oktave zurück). 0 Halbtöne → derselbe Akkord.
 *
 * fromKey = Tonart des Akkords vor dem Transponieren: Ist key die um dieselben Halbtöne verschobene fromKey
 * (Abschnitt bzw. Wechsel mittransponiert), behalten Grundton und Bass ihre Stufe (♭III in C = E♭ → in D♭ F♭),
 * sofern das ohne Doppelvorzeichen geht. Bei 0 Halbtönen bleibt der Akkord unverändert – außer key ist eine
 * enharmonisch andere Schreibweise von fromKey (D♯-Moll → E♭-Moll): dann wird er darin neu geschrieben.
 *
 * Neue Darstellung: Anordnung, vierstimmiger Satz, Spitzenton (als Akkordton) und Festnageln bleiben; die
 * Bass-Oktave (`bassOctave`) wandert mit, sodass der Bass um dieselben Halbtöne verschoben klingt wie der Grundton.
 */
export function transposeChord(chord: Chord, semis: number, key: Key, fromKey?: Key): Chord {
  const eff = effectiveSemis(semis);
  if (eff === 0 && (!fromKey || fromKey.tonic === key.tonic)) return chord;
  const oldPc = chroma(chord.root);
  const byDegree = fromKey && pcOf(chroma(key.tonic) - chroma(fromKey.tonic)) === pcOf(eff) ? fromKey : null;
  const root = (byDegree && spellByDegree(chord.root, byDegree, key)) || spellPc(oldPc + eff, key, chord.quality);
  const base = 12 * (chord.octave + 1) + oldPc + eff;
  let octave = Math.floor(base / 12) - 1;
  if (octave > MAX_OCTAVE) octave -= 1;
  if (octave < MIN_OCTAVE) octave += 1;
  const out: Chord = { ...chord, extensions: [...chord.extensions], root, octave };
  if (chord.bass) {
    const pc = pcOf(chroma(chord.bass) + eff);
    const own = scaleNotes(key);
    const tone = chordNoteNames({ ...out, bass: undefined }).find((n) => chroma(n) === pc);
    out.bass = tone && !DOUBLE.test(tone) ? simpleName(tone, own) : (byDegree && spellByDegree(chord.bass, byDegree, key)) || spellPc(pc, key);
  }
  if (chord.split && chord.bassOctave !== undefined && !chord.customNotes?.length) {
    const shift = 12 * (octave + 1) + chroma(root) - (12 * (chord.octave + 1) + oldPc);
    const bass = splitVoices(chord).bass + shift;
    // unter A0 (sehr tiefe eingespielte Lage): der ganze Akkord eine Oktave höher, nicht nur der Bass
    const up = bass < BASS_FLOOR && octave < MAX_OCTAVE ? 12 : 0;
    out.octave = octave + up / 12;
    out.bassOctave = Math.floor((bass + up) / 12) - 1;
  }
  if (chord.customNotes) {
    out.customNotes = chord.customNotes.map((n) => {
      const m = n + eff;
      return m > MAX_MIDI ? m - 12 : m < MIN_MIDI ? m + 12 : m;
    });
  }
  return out;
}
