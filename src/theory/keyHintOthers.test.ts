import { describe, expect, it } from "vitest";
import { CONFIDENT_SCORE, detectKey, keyHintOf, keyHintOthers, type KeyDetection } from "./keyDetect";
import type { Key } from "./scales";

const k = (tonic: string, scale: "major" | "minor" | "dorian" = "major"): Key => ({ tonic, scale });
const detection = (...ranking: [Key, number][]): KeyDetection => ({ ranking: ranking.map(([key, score]) => ({ key, score })), confident: true });

// „andere ▾“ am Tonart-Hinweis: die nächstbesten zwei erkannten Tonarten
describe("Tonart-Rangliste für „andere ▾“", () => {
  it("Platz 2 ff. mit Wert ≥ CONFIDENT_SCORE, höchstens zwei", () => {
    const d = detection([k("A", "minor"), 0.9], [k("D", "minor"), 0.8], [k("E", "minor"), 0.7], [k("G"), 0.65], [k("F"), 0.1]);
    expect(keyHintOthers(d, k("Bb"), k("A", "minor"))).toEqual([k("D", "minor"), k("E", "minor")]);
    expect(keyHintOthers(d, k("Bb"), k("A", "minor"), 3)).toEqual([k("D", "minor"), k("E", "minor"), k("G")]);
  });

  it("ohne die geltende Tonart (gleich im Sinn der Erkennung: D-Dorisch = D-Moll)", () => {
    const d = detection([k("A", "minor"), 0.9], [k("D", "minor"), 0.8], [k("C"), 0.75], [k("E", "minor"), 0.7]);
    expect(keyHintOthers(d, k("D", "dorian"), k("A", "minor"))).toEqual([k("C"), k("E", "minor")]);
    expect(keyHintOthers(d, k("C"), k("A", "minor"))).toEqual([k("D", "minor"), k("E", "minor")]);
  });

  it("ohne die beste (auch enharmonisch: D♯-Moll = E♭-Moll)", () => {
    const d = detection([k("Eb", "minor"), 0.9], [k("D#", "minor"), 0.9], [k("F#"), 0.8]);
    expect(keyHintOthers(d, k("C"), k("Eb", "minor"))).toEqual([k("F#")]);
  });

  it("unter CONFIDENT_SCORE nichts; ohne Kandidaten leer", () => {
    const d = detection([k("A", "minor"), 0.9], [k("D", "minor"), CONFIDENT_SCORE - 0.01]);
    expect(keyHintOthers(d, k("C"), k("A", "minor"))).toEqual([]);
    expect(keyHintOthers(detection([k("A", "minor"), CONFIDENT_SCORE]), k("C"), k("A", "minor"))).toEqual([]);
    expect(keyHintOthers(detection([k("A", "minor"), 0.9], [k("C"), CONFIDENT_SCORE]), k("G"), k("A", "minor"))).toEqual([k("C")]);
  });

  it("echte Erkennung: die Kandidaten folgen der Rangliste von detectKey", () => {
    const notes = "a3 c4 e4 c4 d4 b3 g#3 b3 a3 c4 e4 a4 g#4 e4 b3 a3".split(" ").map((n, i) => {
      const names: Record<string, number> = { a3: 57, b3: 59, "g#3": 56, c4: 60, d4: 62, e4: 64, "g#4": 68, a4: 69 };
      return { pitch: names[n], beats: 1, accent: i % 4 === 0 ? ("downbeat" as const) : ("light" as const) };
    });
    const d = detectKey(notes);
    const best = keyHintOf(d, k("C"));
    expect(best).toEqual(k("A", "minor"));
    const others = keyHintOthers(d, k("C"), best!);
    const want = d.ranking.slice(1).filter((c) => c.score >= CONFIDENT_SCORE && !(c.key.tonic === "C" && c.key.scale === "major")).slice(0, 2).map((c) => c.key);
    expect(others).toEqual(want);
    expect(others.length).toBeLessThanOrEqual(2);
  });
});
