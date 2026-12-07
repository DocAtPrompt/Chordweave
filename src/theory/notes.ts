import { Interval, Note } from "tonal";

export const PC_NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

export function chroma(name: string): number {
  const n = Note.get(name);
  if (n.empty) throw new Error(`Ungültiger Ton: ${name}`);
  return n.chroma;
}

export function transpose(name: string, interval: string): string {
  const r = Note.transpose(name, interval);
  if (!r) throw new Error(`Transposition fehlgeschlagen: ${name} + ${interval}`);
  return r;
}

export function semitones(interval: string): number {
  const s = Interval.semitones(interval);
  if (s === undefined || Number.isNaN(s)) throw new Error(`Ungültiges Intervall: ${interval}`);
  return s;
}

export function pretty(name: string): string {
  return name.charAt(0) + name.slice(1).replace(/##/g, "𝄪").replace(/#/g, "♯").replace(/b/g, "♭");
}

export function midiToName(midi: number): string {
  return PC_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
}

export function pcDistance(fromName: string, toName: string): number {
  return (chroma(toName) - chroma(fromName) + 12) % 12;
}

/** Leiterfremde F♭/C♭/E♯/B♯ werden einfach geschrieben. */
const ODD_NAMES: Record<string, string> = { Fb: "E", Cb: "B", "E#": "F", "B#": "C" };

/** Löst Doppelvorzeichen auf (E♭♭ → D, F𝄪 → G); andere Namen bleiben. */
export function simplifyDouble(name: string): string {
  return /(##|bb)/.test(name) ? Note.simplify(name) : name;
}

/**
 * Lesbare Schreibweise eines Grundtons: ohne Doppelvorzeichen, F♭/C♭/E♯/B♯ einfach (C♭ → B) – außer sie stehen
 * in keep (z. B. den Tönen der Tonleiter: C♭ in G♭ bleibt).
 */
export function simpleName(name: string, keep: readonly string[] = []): string {
  const s = simplifyDouble(name);
  return s in ODD_NAMES && !keep.includes(s) ? ODD_NAMES[s] : s;
}
