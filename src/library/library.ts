import { normalizeKey, parseRomanSpelled, type Chord, type Key } from "../theory";
import type { Template } from "./templates";

export interface ResolvedTemplate {
  /** Tonart, in der die Stufen aufgelöst wurden (Moll-Vorlagen in Dur: gleichnamiges Moll). */
  key: Key;
  chords: Chord[];
  beats: number[];
}

/**
 * Auflösungstonart: Moll-Vorlagen in natürlich Moll, Dur-Vorlagen in Dur, jeweils auf der Tonika der aktuellen
 * Tonart. Modale Tonarten (Dorisch, Mixolydisch …) wechseln zum gleichnamigen Moll bzw. Dur.
 */
export function templateKey(t: Template, key: Key): Key {
  const scale = t.mode === "minor" ? "minor" : "major";
  return key.scale === scale ? key : { tonic: key.tonic, scale };
}

/**
 * Löst eine Vorlage in konkrete Akkorde auf; null, wenn eine Stufe nicht lesbar ist. Die gewählte Schreibweise
 * der Tonika bleibt, außer ihre Tonleiter hätte Doppelvorzeichen (normalizeKey: D♯-Dur → E♭-Dur). Leiterfremde
 * Grundtöne F♭/C♭/E♯/B♯ werden einfach geschrieben (F♭7 in D♭ → E7); leitereigene (C♭ in G♭) bleiben.
 */
export function resolveTemplate(t: Template, key: Key): ResolvedTemplate | null {
  const k = normalizeKey(templateKey(t, key));
  const chords: Chord[] = [];
  for (const step of t.steps) {
    const c = parseRomanSpelled(step.roman, k);
    if (!c) return null;
    chords.push(c);
  }
  return { key: k, chords, beats: t.steps.map((s) => s.beats) };
}

// Kleinschreibung, ♭/♯ als b/#, Gedankenstriche als Bindestrich.
const norm = (s: string) => s.toLowerCase().replace(/♭/g, "b").replace(/♯/g, "#").replace(/[–—‐]/g, "-");

/**
 * Suche im Namen (vom Aufrufer in der aktuellen Sprache übergeben) und in den Stufen, ohne Groß-/Kleinschreibung,
 * ♭/b und ♯/# gleichwertig.
 */
export function matchesQuery(t: Template, query: string, name: string): boolean {
  const q = norm(query.trim());
  if (!q) return true;
  return norm(name).includes(q) || norm(t.steps.map((s) => s.roman).join(" ")).includes(q);
}
