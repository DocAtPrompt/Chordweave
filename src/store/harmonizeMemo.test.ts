// Zwischenspeicher der Harmonisierung: Schlüssel gehasht (der ganze JSON-Text der Eingaben wäre bei 512 Takten
// ≈ 80–120 KB je Eintrag) und Grenze nach gespeicherten Akkorden, nicht nur nach Einträgen.
import { describe, expect, it } from "vitest";
import { HARMONY_VARIANTS, type HarmonizedChord } from "../theory";
import { HarmonizeMemo, MEMO_CHORDS, harmonizeItems, memoKey } from "./harmonize";
import { distributeNotes, type AbsNote } from "./melody";
import type { TimelineItem } from "./progression";

function piece(bars: number, shift = 0): TimelineItem[] {
  const notes: AbsNote[] = [];
  for (let t = 0; t < bars * 4; t += 0.5) notes.push({ start: t, beats: 0.5, pitch: 60 + (((t * 7) % 12) | 0) + shift, velocity: 90 });
  return distributeNotes(Array.from({ length: bars }, (_, i): TimelineItem => ({ id: `${i}`, chord: null, beats: 4 })), notes);
}

const C = { tonic: "C", scale: "major" } as const;

describe("Zwischenspeicher der Harmonisierung", () => {
  it("Schlüssel: kurz, gleiche Eingaben gleich, andere verschieden", () => {
    const long = JSON.stringify(Array.from({ length: 20000 }, (_, i) => [i, i * 0.25, 60 + (i % 12)]));
    expect(memoKey(long).length).toBeLessThan(40);
    expect(memoKey(long)).toBe(memoKey(long));
    expect(memoKey(long)).not.toBe(memoKey(long.replace("[5,1.25,65]", "[5,1.25,66]")));
    expect(memoKey("a")).not.toBe(memoKey("b"));
    // keine Kollision unter vielen ähnlichen Schlüsseln
    const seen = new Set<string>();
    for (let i = 0; i < 20000; i++) seen.add(memoKey(`["plain",false,${i},[60,61]]`));
    expect(seen.size).toBe(20000);
  });

  it("512 Takte: kurze Schlüssel, gespeicherte Akkorde begrenzt, Wiederholung ohne neue Suche", () => {
    const memo = new HarmonizeMemo();
    const items = piece(512);
    const run = () => {
      const done: HarmonizedChord[][] = [];
      for (const variant of HARMONY_VARIANTS) {
        done.push(harmonizeItems(items, { num: 4, den: 4 }, C, 0, items.length - 1, { variant, rhythm: "bar", style: null, avoid: [...done], memo }).chords);
      }
      return done;
    };
    const first = run();
    const searches = memo.searches;
    expect(run()).toEqual(first);
    expect(memo.searches).toBe(searches);
    const s = memo.stats();
    expect(s.keyLength).toBeLessThan(40);
    expect(s.chords).toBeLessThanOrEqual(MEMO_CHORDS);
    // weitere Melodien: der Speicher wächst nicht über die Grenze, der neueste Eintrag bleibt
    for (let k = 1; k <= 6; k++) {
      const other = piece(512, k);
      harmonizeItems(other, { num: 4, den: 4 }, C, 0, other.length - 1, { variant: "plain", rhythm: "bar", style: null, memo });
      expect(memo.stats().chords).toBeLessThanOrEqual(MEMO_CHORDS);
    }
    const before = memo.searches;
    const last = piece(512, 6);
    harmonizeItems(last, { num: 4, den: 4 }, C, 0, last.length - 1, { variant: "plain", rhythm: "bar", style: null, memo });
    expect(memo.searches).toBe(before);
  }, 120_000);
});
