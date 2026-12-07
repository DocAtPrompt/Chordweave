// Laufzeit der Harmonisierung: Arbeitsmaß ohne Uhr (gerechnete Übergänge und Bewertungen einer Note über einem
// Kandidaten, deterministisch) und eine robuste Zeitmessung (Minimum aus drei Wiederholungen, großzügige Grenze, wie
// `fretboard/find.test.ts` bzw. die Zeit-Tests der Stimmführung).
import { describe, expect, it } from "vitest";
import { HARMONY_VARIANTS, type HarmonizedChord, type HarmonizeWork, type Key } from "../theory";
import { randomSource } from "../testing/harmonizeFuzz";
import { timeLimit } from "../testing/timeLimit";
import { harmonizeItems, type HarmonyRhythm } from "./harmonize";
import { distributeNotes, type AbsNote } from "./melody";
import type { TimelineItem } from "./progression";

const C: Key = { tonic: "C", scale: "major" };
const FOUR = { num: 4, den: 4 } as const;

/** bars Takte 4/4 mit einer Achtel-Melodie aus C-Dur (Zufall mit Seed). */
function project(bars: number): TimelineItem[] {
  const rnd = randomSource(3);
  const sc = [0, 2, 4, 5, 7, 9, 11];
  const notes: AbsNote[] = [];
  for (let t = 0; t < bars * 4; t += 0.5) notes.push({ start: t, beats: 0.5, pitch: 60 + sc[Math.floor(rnd() * 7)] + 12 * Math.floor(rnd() * 2), velocity: 90 });
  return distributeNotes(Array.from({ length: bars }, (_, i): TimelineItem => ({ id: `${i}`, chord: null, beats: 4 })), notes);
}

/** Die fünf Stufen wie im Reiter (Abstand zu den vorigen), ohne Stimmführung. */
function fiveVariants(items: TimelineItem[], rhythm: HarmonyRhythm, work?: HarmonizeWork) {
  const done: HarmonizedChord[][] = [];
  for (const variant of HARMONY_VARIANTS) {
    done.push(harmonizeItems(items, FOUR, C, 0, items.length - 1, { variant, rhythm, style: null, avoid: [...done], work }).chords);
  }
}

describe("Arbeitsmaß der Harmonisierung", () => {
  // Gemessen 2026-10-29: 512 Takte je Takt 1 271 Übergänge / 307 200 Bewertungen; 128 Takte frei 1 271 / 325 125.
  // Ohne die Zwischenspeicher wäre es je Spanne × Kandidat × Vorgänger ein Übergang bzw. je Spanne jede Note (bei
  // „frei“ ein Vielfaches) – die Grenzen lassen etwa 10 % Luft.
  it("512 Takte je Takt, fünf Stufen", () => {
    const work = { transitions: 0, fits: 0 };
    fiveVariants(project(512), "bar", work);
    expect(work.transitions).toBeLessThanOrEqual(1_400);
    expect(work.fits).toBeLessThanOrEqual(340_000);
  }, 60_000);

  it("128 Takte frei, fünf Stufen", () => {
    const work = { transitions: 0, fits: 0 };
    fiveVariants(project(128), "free", work);
    expect(work.transitions).toBeLessThanOrEqual(1_400);
    expect(work.fits).toBeLessThanOrEqual(360_000);
  }, 60_000);
});

describe("Laufzeit der Harmonisierung", () => {
  // Gemessen 2026-10-29 (ohne Last): 32 Takte frei, fünf Stufen ≈ 100 ms; 128 Takte frei, eine Stufe ≈ 140 ms
  // (vorher ≈ 750 ms bzw. ≈ 1 200 ms). Die Grenzen finden Regressionen um Faktor 5 und mehr, ohne unter Last zu flackern.
  const min3 = (f: () => void) => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      f();
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };

  it("32 Takte frei, fünf Stufen: < 1 s (Minimum aus 3)", () => {
    const items = project(32);
    fiveVariants(items, "free");
    expect(min3(() => fiveVariants(items, "free"))).toBeLessThan(timeLimit(1000));
  }, timeLimit(60_000));

  it("128 Takte frei, eine Stufe: < 1,5 s (Minimum aus 3)", () => {
    const items = project(128);
    expect(min3(() => harmonizeItems(items, FOUR, C, 0, 127, { variant: "jazz", rhythm: "free", style: null }))).toBeLessThan(timeLimit(1500));
  }, timeLimit(60_000));
});
