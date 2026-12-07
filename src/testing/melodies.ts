// Test-Melodien der Harmonisierung: freie Melodien (Volkslied, Klassik, Hymne, traditionell) und zwei eigene: 01 „Alle
// meine Entchen“, 02 „Ode an die Freude“, 03 „Amazing Grace“, 04 „Greensleeves“, 05 „Bruder Jakob“, 06 „When the Saints
// Go Marching In“, 07 Pop-Hook, 08 Jazz-Linie.
// Notation: „ton:Länge“ in Beats (Viertel), „r“ = Pause, Takte nur zur Lesbarkeit mit „|“.
import { barBeats, type Meter } from "../meter";
import type { AbsNote } from "../store/melody";
import { Note } from "tonal";

export interface TestMelody {
  /** Kennung (kurzer Titel, z. B. in Testnamen). */
  id: string;
  meter: Meter;
  /** Erwartete Tonart (Erkennung). */
  key: { tonic: string; scale: string };
  bpm: number;
  text: string;
}

/** „c4:1 d4:.5 r:.5 | …“ → Noten (absolut, Beats); prüft, dass jeder Takt voll ist. */
export function parseMelody(text: string, meter: Meter): AbsNote[] {
  const out: AbsNote[] = [];
  let t = 0;
  const bar = barBeats(meter);
  text.split("|").forEach((part, b) => {
    const start = t;
    for (const tok of part.trim().split(/\s+/).filter(Boolean)) {
      const [name, len] = tok.split(":");
      const beats = Number(len);
      if (!(beats > 0)) throw new Error(`Länge fehlt: ${tok}`);
      if (name !== "r") {
        const pitch = Note.midi(name.charAt(0).toUpperCase() + name.slice(1));
        if (pitch === null) throw new Error(`Ton unbekannt: ${tok}`);
        out.push({ start: t, beats, pitch, velocity: 100 });
      }
      t += beats;
    }
    if (Math.abs(t - start - bar) > 1e-9) throw new Error(`Takt ${b + 1}: ${t - start} statt ${bar} Beats`);
  });
  return out;
}

const FOUR: Meter = { num: 4, den: 4 };

export const TEST_MELODIES: TestMelody[] = [
  {
    id: "01-entchen", meter: FOUR, key: { tonic: "C", scale: "major" }, bpm: 100,
    text: `c4:1 d4:1 e4:1 f4:1 | g4:2 g4:2 | a4:1 a4:1 a4:1 a4:1 | g4:4 | a4:1 a4:1 a4:1 a4:1 | g4:4 |
      f4:1 f4:1 f4:1 f4:1 | e4:2 e4:2 | d4:1 d4:1 d4:1 d4:1 | c4:4`,
  },
  {
    id: "02-ode", meter: FOUR, key: { tonic: "D", scale: "major" }, bpm: 104,
    text: `f#4:1 f#4:1 g4:1 a4:1 | a4:1 g4:1 f#4:1 e4:1 | d4:1 d4:1 e4:1 f#4:1 | f#4:1.5 e4:.5 e4:2 |
      f#4:1 f#4:1 g4:1 a4:1 | a4:1 g4:1 f#4:1 e4:1 | d4:1 d4:1 e4:1 f#4:1 | e4:1.5 d4:.5 d4:2 |
      e4:1 e4:1 f#4:1 d4:1 | e4:1 f#4:.5 g4:.5 f#4:1 d4:1 | e4:1 f#4:.5 g4:.5 f#4:1 e4:1 | d4:1 e4:1 a3:2 |
      f#4:1 f#4:1 g4:1 a4:1 | a4:1 g4:1 f#4:1 e4:1 | d4:1 d4:1 e4:1 f#4:1 | e4:1.5 d4:.5 d4:2`,
  },
  {
    id: "03-amazing", meter: { num: 3, den: 4 }, key: { tonic: "G", scale: "major" }, bpm: 80,
    text: `r:2 d4:1 | g4:2 b4:.5 g4:.5 | b4:2 a4:1 | g4:2 e4:1 | d4:2 d4:1 | g4:2 b4:.5 g4:.5 | b4:2 a4:1 | d5:3 |
      d5:2 b4:1 | d5:1.5 b4:.5 d5:.5 b4:.5 | g4:2 d4:1 | e4:1.5 g4:.5 g4:.5 e4:.5 | d4:2 d4:1 | g4:2 b4:.5 g4:.5 |
      b4:2 a4:1 | g4:3`,
  },
  {
    id: "04-greensleeves", meter: { num: 6, den: 8 }, key: { tonic: "A", scale: "minor" }, bpm: 66,
    text: `r:2.5 a4:.5 | c5:1 d5:.5 e5:.75 f5:.25 e5:.5 | d5:1 b4:.5 g4:.75 a4:.25 b4:.5 | c5:1 a4:.5 a4:.75 g#4:.25 a4:.5 |
      b4:1 g#4:.5 e4:1 a4:.5 | c5:1 d5:.5 e5:.75 f5:.25 e5:.5 | d5:1 b4:.5 g4:.75 a4:.25 b4:.5 |
      c5:.75 b4:.25 a4:.5 g#4:.75 f#4:.25 g#4:.5 | a4:1.5 a4:1.5 |
      g5:1.5 g5:.75 f#5:.25 e5:.5 | d5:1 b4:.5 g4:.75 a4:.25 b4:.5 | c5:1 a4:.5 a4:.75 g#4:.25 a4:.5 | b4:1 g#4:.5 e4:1.5 |
      g5:1.5 g5:.75 f#5:.25 e5:.5 | d5:1 b4:.5 g4:.75 a4:.25 b4:.5 | c5:.75 b4:.25 a4:.5 g#4:.75 f#4:.25 g#4:.5 | a4:3`,
  },
  {
    id: "05-jakob", meter: FOUR, key: { tonic: "G", scale: "major" }, bpm: 112,
    text: `g4:1 a4:1 b4:1 g4:1 | g4:1 a4:1 b4:1 g4:1 | b4:1 c5:1 d5:2 | b4:1 c5:1 d5:2 |
      d5:.5 e5:.5 d5:.5 c5:.5 b4:1 g4:1 | d5:.5 e5:.5 d5:.5 c5:.5 b4:1 g4:1 | g4:1 d4:1 g4:2 | g4:1 d4:1 g4:2`,
  },
  {
    id: "06-saints", meter: FOUR, key: { tonic: "F", scale: "major" }, bpm: 120,
    text: `r:1 f4:1 a4:1 bb4:1 | c5:4 | r:1 f4:1 a4:1 bb4:1 | c5:4 | r:1 f4:1 a4:1 bb4:1 | c5:2 a4:2 | f4:2 a4:2 | g4:4 |
      r:1 a4:1 a4:1 g4:1 | f4:3 f4:1 | a4:2 c5:2 | c5:1 bb4:3 | r:1 a4:1 bb4:1 c5:1 | a4:2 f4:2 | g4:4 | f4:4`,
  },
  {
    id: "07-pophook", meter: FOUR, key: { tonic: "A", scale: "minor" }, bpm: 100,
    text: `e5:.5 e5:.5 d5:.5 c5:1 a4:1.5 | r:.5 c5:.5 d5:.5 e5:1 g5:.5 e5:1 | d5:.5 d5:.5 c5:.5 b4:1 g4:1.5 |
      r:.5 g4:.5 a4:.5 b4:.5 c5:1 b4:1 | e5:.5 e5:.5 d5:.5 c5:1 a4:1.5 | r:.5 c5:.5 d5:.5 e5:1 a5:1.5 |
      g5:.5 e5:.5 d5:.5 c5:1 d5:.5 e5:1 | a4:4`,
  },
  {
    id: "08-jazzlinie", meter: FOUR, key: { tonic: "C", scale: "major" }, bpm: 132,
    text: `d5:.5 e5:.5 f5:.5 a5:.5 c6:1 b5:1 | a5:.5 g5:.5 f5:.5 d5:.5 b4:1 r:1 | e5:.5 g5:.5 b5:.5 d6:.5 c6:2 |
      r:1 a5:.5 g5:.5 e5:1 c5:1 | f5:.5 a5:.5 c6:.5 e6:.5 d6:1 c6:1 | b5:.5 a5:.5 g#5:.5 f5:.5 e5:1 d5:1 |
      c5:.5 e5:.5 a5:.5 g5:.5 f5:.5 d5:.5 b4:1 | c5:4`,
  },
];
