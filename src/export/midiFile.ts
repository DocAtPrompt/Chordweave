import { Midi } from "@tonejs/midi";
import { parentMajor } from "../notation/staff";
import { chroma, isMajorLike, type Key } from "../theory";
import { beatsToSeconds, type NoteEvent } from "../transport/events";
import type { Meter } from "../meter";
import type { KeyChangeAt } from "./keys";
import type { TimeSigAt } from "./meters";

export interface MidiExportOptions {
  bpm: number;
  start: number;
  end: number;
  name: string;
  /** Spurnamen in der Sprache der Oberfläche (`melody` nur nötig, wenn Melodie-Ereignisse vorkommen). */
  trackNames: { chord: string; bass: string; melody?: string };
  /**
   * MIDI-Kanal der Melodie-Spur (1–16; Standard 2). Akkord- und Bass-Spur liegen immer auf Kanal 1.
   */
  melodyChannel?: number;
  /**
   * Tonarten (Key-Signature-Ereignisse): Tonart am Bereichsanfang (Zeit 0) und je Wechsel, Zeiten in Schlägen relativ
   * zum Bereichsanfang (keyChangesInRange). Ohne Angabe keine Ereignisse.
   */
  keys?: readonly KeyChangeAt[];
  /**
   * Taktangaben (Time-Signature-Ereignisse): am Bereichsanfang (Zeit 0), an Wechseln und verkürzten Takten
   * (timeSigsInRange). Ohne Angabe 4/4 am Anfang.
   */
  timeSigs?: readonly TimeSigAt[];
}

/**
 * MIDI-Takte je Metronomschlag (Time Signature „cc“, 24 = Viertel): punktierte Viertel (36) bei Achtel-Takten mit
 * Zähler durch 3 (3/8, 6/8, 9/8, 12/8), sonst Achtel (12) bei x/8, Viertel (24) bei x/4. @tonejs/midi schreibt immer 24.
 */
export function midiMetronome(sig: Meter): number {
  if (sig.den === 4) return 24;
  return sig.num % 3 === 0 ? 36 : 12;
}

/** Durtonarten mit ihrer Vorzeichenzahl (−7 … 7), wie sie die MIDI-Key-Signature kennt. */
const SIGNATURES: Record<string, number> = {
  Cb: -7, Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6, "C#": 7,
};
const NAMES = Object.fromEntries(Object.entries(SIGNATURES).map(([name, sf]) => [sf, name]));

/**
 * Key Signature einer Tonart: Vorzeichen der zugehörigen Durtonleiter (Dur, Moll, Kirchentonarten), bei anderen Skalen
 * die Vorzeichnung von Dur bzw. Moll auf der Tonika; Kennung Dur/Moll nach `isMajorLike`. Mehr als sieben Vorzeichen
 * (G♯-Dur) → enharmonisch nächstliegende Vorzeichnung (A♭-Dur).
 */
export function midiKeySignature(key: Key): { sf: number; minor: boolean } {
  const minor = !isMajorLike(key);
  const major = parentMajor(key) ?? parentMajor({ tonic: key.tonic, scale: minor ? "minor" : "major" })!;
  if (major in SIGNATURES) return { sf: SIGNATURES[major], minor };
  // Gleiche Tonklasse, möglichst wenige Vorzeichen (6 ♯ / 6 ♭ gleich weit: Schreibweise der Tonika entscheidet)
  const pc = chroma(major);
  const options = Object.entries(SIGNATURES).filter(([name]) => chroma(name) === pc).map(([, sf]) => sf);
  const flat = major.includes("b");
  options.sort((a, b) => Math.abs(a) - Math.abs(b) || (flat ? a - b : b - a));
  return { sf: options[0], minor };
}

/**
 * Korrigiert die Kopfspur nach @tonejs/midi 2.0.28: die Vorzeichenzahl der Key-Signature-Ereignisse (um 14 verschoben
 * geschrieben: Index + 7 statt Index − 7) und den Metronomschlag der Time-Signature-Ereignisse (immer 24). Die
 * Ereignisse jeder Art stehen in zeitlicher Reihenfolge wie `sfs` bzw. `ccs`.
 */
function patchHeader(bytes: Uint8Array, sfs: number[], ccs: number[]): void {
  let p = 14 + 8; // MThd (14 Bytes) und Kopf der ersten Spur
  const varint = () => {
    let v = 0;
    let b: number;
    do {
      b = bytes[p++];
      v = (v << 7) | (b & 0x7f);
    } while (b & 0x80);
    return v;
  };
  let n = 0;
  let c = 0;
  while (p < bytes.length && (n < sfs.length || c < ccs.length)) {
    varint();
    if (bytes[p++] !== 0xff) throw new Error("MIDI-Export: unerwartetes Ereignis in der Kopfspur");
    const type = bytes[p++];
    const len = varint();
    if (type === 0x59 && len === 2 && n < sfs.length) bytes[p] = sfs[n++] & 0xff;
    if (type === 0x58 && len === 4 && c < ccs.length) bytes[p + 2] = ccs[c++];
    if (type === 0x2f) break;
    p += len;
  }
  if (n !== sfs.length) throw new Error("MIDI-Export: Tonart-Ereignisse nicht gefunden");
  if (c !== ccs.length) throw new Error("MIDI-Export: Taktart-Ereignisse nicht gefunden");
}

/**
 * Erzeugt eine MIDI-Datei (Typ 1) mit Akkord-Spur und – falls vorhanden – Bass-Spur und Melodie-Spur (auf dem
 * Melodie-Kanal; Namen aus den Optionen). Ohne Melodie-Ereignisse byte-gleich wie ohne Melodiespur.
 */
export function buildMidiFile(events: NoteEvent[], opts: MidiExportOptions): Uint8Array {
  const midi = new Midi();
  midi.name = opts.name;
  midi.header.setTempo(opts.bpm);
  const length = opts.end - opts.start;
  const sigs = (opts.timeSigs?.length ? opts.timeSigs : [{ time: 0, sig: { num: 4, den: 4 } as Meter }])
    .filter((x, i) => i === 0 || (x.time > 0 && x.time < length))
    .map((x) => ({ ticks: Math.round(x.time * midi.header.ppq), sig: x.sig }));
  for (const x of sigs) midi.header.timeSignatures.push({ ticks: x.ticks, timeSignature: [x.sig.num, x.sig.den] });
  const keys = (opts.keys ?? [])
    .filter((k) => k.time >= 0 && k.time < opts.end - opts.start)
    .map((k) => ({ ticks: Math.round(k.time * midi.header.ppq), ...midiKeySignature(k.key) }));
  for (const k of keys) midi.header.keySignatures.push({ ticks: k.ticks, key: NAMES[k.sf], scale: k.minor ? "minor" : "major" });
  midi.header.update();
  const inRange = events.filter((e) => e.time >= opts.start && e.time < opts.end);
  const parts: { part: "chord" | "bass" | "melody"; name: string }[] = [
    { part: "chord", name: opts.trackNames.chord },
    { part: "bass", name: opts.trackNames.bass },
    { part: "melody", name: opts.trackNames.melody ?? "Melody" },
  ];
  for (const { part, name } of parts) {
    const notes = inRange.filter((e) => (e.part ?? "chord") === part);
    if (!notes.length && part !== "chord") continue;
    const track = midi.addTrack();
    track.name = name;
    if (part === "melody") track.channel = Math.min(16, Math.max(1, Math.round(opts.melodyChannel ?? 2))) - 1;
    for (const e of notes) {
      const end = Math.min(e.time + e.duration, opts.end);
      track.addNote({
        midi: e.midi,
        time: beatsToSeconds(e.time - opts.start, opts.bpm),
        duration: beatsToSeconds(end - e.time, opts.bpm),
        velocity: e.velocity,
      });
    }
  }
  const bytes = midi.toArray();
  patchHeader(bytes, keys.map((k) => k.sf), sigs.map((x) => midiMetronome(x.sig)));
  return bytes;
}
