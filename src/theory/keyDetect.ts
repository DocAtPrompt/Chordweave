// Tonart-Erkennung aus der Melodie, rein: Rangliste der 24 Dur-/Moll-Tonarten nach der Korrelation
// der gewichteten Tonklassen-Verteilung mit Tonart-Profilen (Krumhansl–Schmuckler-Verfahren mit den Profilen von
// Temperley, die für Melodien zuverlässiger sind als die Hörtest-Profile von Krumhansl–Kessler).
// Gewichte: Dauer × Betonung des Einsatzes; Schluss- und Anfangston stützen die Tonika (Dur/Parallel-Moll teilen den
// Tonvorrat – dort entscheidet meist der Schlusston).
import type { MelodyAccent } from "./melodyFit";
import { chroma } from "./notes";
import { hasMajorThird, type Key } from "./scales";

/** Melodienote für die Erkennung: Tonhöhe (MIDI), klingende Länge (Beats), Betonung des Einsatzes. */
export interface KeyNote {
  pitch: number;
  beats: number;
  accent: MelodyAccent;
}

export interface KeyCandidate {
  key: Key;
  /** Korrelation mit dem Profil plus Stützen (−1 … ≈ 1,2). */
  score: number;
}

export interface KeyDetection {
  /** Absteigend nach `score`; leer ohne Noten. */
  ranking: KeyCandidate[];
  /** Erkennung sicher genug für den Hinweis „Klingt nach … – übernehmen?“. */
  confident: boolean;
}

/**
 * Profile nach D. Temperley, „What's Key for Key? The Krumhansl-Schmuckler Key-Finding Algorithm Reconsidered“,
 * Music Perception 17/1 (1999), Tab. 2 (aus dem Lehrbuch-Korpus Kostka–Payne): Index = Halbtonabstand zur Tonika.
 */
export const KEY_PROFILE_MAJOR = [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0];
export const KEY_PROFILE_MINOR = [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0];

/**
 * Gewicht des Einsatzes nach Betonung (wie `MELODY_ACCENT_WEIGHT` der Reibungen, etwas flacher: die Dauer zählt hier
 * mehr als die Betonung).
 */
export const KEY_ACCENT_WEIGHT: Record<MelodyAccent, number> = { downbeat: 1.8, strong: 1.4, light: 1.15, offbeat: 1 };

/**
 * Stütze durch den Schlusston (Melodien enden fast immer auf der Tonika, sonst auf Terz oder Quinte) bzw. den
 * Anfangston (schwächer, Auftakte beginnen oft auf der Quinte). Größenordnung: der Abstand Dur ↔ Parallel-Moll in der
 * Korrelation liegt bei gleichem Tonvorrat meist unter 0,1.
 */
export const FINAL_TONIC = 0.12;
export const FINAL_CHORD_TONE = 0.04;
export const FIRST_TONIC = 0.04;

/** Sicher genug: bester Wert mindestens so hoch und mit diesem Abstand zum zweitbesten. */
export const CONFIDENT_SCORE = 0.6;
export const CONFIDENT_MARGIN = 0.06;
/**
 * Und genug Material: ein Takt Arpeggio („F A C E“) korreliert mit einem Profil schon hoch, sagt
 * über die Tonart aber wenig – mindestens acht Noten und acht Beats klingende Dauer (zwei Takte 4/4).
 */
export const CONFIDENT_NOTES = 8;
export const CONFIDENT_BEATS = 8;
/**
 * Der Hinweis „Klingt nach …“ verlangt zusätzlich, dass die erkannte Tonart deutlich besser passt als die geltende:
 * eine Melodie, die zu beiden passt, soll die Wahl des Nutzers nicht in Frage stellen. Gemessen 2026-10-29: eine
 * C-Dur-Pentatonik, die auf A endet, liegt für A-Moll bis ≈ 0,20 vor C-Dur (gleicher Tonvorrat, nur der Schlusston
 * entscheidet), eine Phrase mit Halbschluss auf der Quinte ≈ 0,15 vor der Dominante (C-Dur 0,79, G-Dur 0,64); die
 * Test-Melodien in einem Projekt in der Parallele liegen ab ≈ 0,23 vorn (Ausnahme Greensleeves ≈ 0,09), in der
 * Dominante bzw. Subdominante ab ≈ 0,25. 0,21 trennt beides.
 */
export const HINT_MARGIN = 0.21;

/** Schreibweise der Tonika je Tonklasse (wenigste Vorzeichen; bei sechs ♭ bzw. ♯ in Dur F♯, in Moll E♭). */
const MAJOR_TONIC = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_TONIC = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

const pcOf = (n: number) => ((n % 12) + 12) % 12;

function correlate(hist: readonly number[], profile: readonly number[], shift: number): number {
  const n = 12;
  let mh = 0;
  let mp = 0;
  for (let i = 0; i < n; i++) {
    mh += hist[i];
    mp += profile[i];
  }
  mh /= n;
  mp /= n;
  let num = 0;
  let dh = 0;
  let dp = 0;
  for (let i = 0; i < n; i++) {
    const h = hist[(i + shift) % n] - mh;
    const p = profile[i] - mp;
    num += h * p;
    dh += h * h;
    dp += p * p;
  }
  return dh && dp ? num / Math.sqrt(dh * dp) : 0;
}

/** Rangliste der Dur-/Moll-Tonarten für die Melodie (Noten in zeitlicher Reihenfolge). */
export function detectKey(notes: readonly KeyNote[]): KeyDetection {
  if (!notes.length) return { ranking: [], confident: false };
  const hist = new Array<number>(12).fill(0);
  for (const n of notes) hist[pcOf(n.pitch)] += Math.max(0.25, n.beats) * KEY_ACCENT_WEIGHT[n.accent];
  const first = pcOf(notes[0].pitch);
  const last = pcOf(notes[notes.length - 1].pitch);
  const ranking: KeyCandidate[] = [];
  for (let t = 0; t < 12; t++) {
    for (const minor of [false, true]) {
      let score = correlate(hist, minor ? KEY_PROFILE_MINOR : KEY_PROFILE_MAJOR, t);
      const rel = pcOf(last - t);
      if (rel === 0) score += FINAL_TONIC;
      else if (rel === 7 || rel === (minor ? 3 : 4)) score += FINAL_CHORD_TONE;
      if (pcOf(first - t) === 0) score += FIRST_TONIC;
      ranking.push({ key: { tonic: (minor ? MINOR_TONIC : MAJOR_TONIC)[t], scale: minor ? "minor" : "major" }, score });
    }
  }
  ranking.sort((a, b) => b.score - a.score);
  const distinct = new Set(notes.map((n) => pcOf(n.pitch))).size;
  const beats = notes.reduce((sum, n) => sum + n.beats, 0);
  const confident =
    distinct >= 4 && notes.length >= CONFIDENT_NOTES && beats >= CONFIDENT_BEATS - 1e-9 &&
    ranking[0].score >= CONFIDENT_SCORE && ranking[0].score - ranking[1].score >= CONFIDENT_MARGIN;
  return { ranking, confident };
}

/**
 * Dieselbe Tonart im Sinn der Erkennung: gleiche Tonklasse der Tonika und Dur bzw. Moll nach der Terz
 * (D♯-Moll = E♭-Moll, D-Dorisch = D-Moll, G-Mixolydisch = G-Dur) – die Erkennung kennt nur Dur und Moll.
 */
export function sameDetectedKey(a: Key, b: Key): boolean {
  return pcOf(chroma(a.tonic)) === pcOf(chroma(b.tonic)) && hasMajorThird(a.scale) === hasMajorThird(b.scale);
}

/**
 * Tonart für den Hinweis „Klingt nach … – übernehmen?“: die erkannte, wenn sie sicher ist, sich von der geltenden
 * unterscheidet (`sameDetectedKey`) und um `HINT_MARGIN` besser passt als diese; sonst null.
 */
export function keyHintOf(detection: KeyDetection, current: Key): Key | null {
  if (!detection.confident || !detection.ranking.length) return null;
  const best = detection.ranking[0];
  if (sameDetectedKey(best.key, current)) return null;
  const own = detection.ranking.find((c) => sameDetectedKey(c.key, current));
  if (own && best.score - own.score < HINT_MARGIN - 1e-9) return null;
  return best.key;
}

/**
 * Weitere Tonarten für „andere ▾“ am Tonart-Hinweis: die nächstbesten der Rangliste
 * (Platz 2 ff.) mit Wert ≥ `CONFIDENT_SCORE`, die weder der geltenden noch der besten Tonart gleichen
 * (`sameDetectedKey`), höchstens limit; keine → leer (dann entfällt „andere ▾“).
 */
export function keyHintOthers(detection: KeyDetection, current: Key, best: Key, limit = 2): Key[] {
  const out: Key[] = [];
  for (const c of detection.ranking.slice(1)) {
    if (out.length >= limit || c.score < CONFIDENT_SCORE - 1e-9) break;
    if (sameDetectedKey(c.key, current) || sameDetectedKey(c.key, best)) continue;
    out.push(c.key);
  }
  return out;
}
