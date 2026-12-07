// DP der Harmonisierung gegen Brute Force: auf kleinen Fällen jede Segmentierung × jede Akkordwahl nachrechnen – die DP
// (mit Zwischenspeichern) findet das Minimum, und ihr Weg kostet genau die gemeldeten Kosten.
import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import * as theory from "../theory";
import {
  CHANGE_AT, HARMONY_VARIANTS, SYNCOPATED, VARIANT_RULES, chordKey, harmonize, harmonyVocabulary,
  makeChord, melodyFitsOver, type HarmonyContext, type HarmonyUnit, type Key,
} from "../theory";
import { HARMONIZE_INTERNALS } from "../theory/harmonize";
import { randomSource } from "../testing/harmonizeFuzz";
import { harmonyUnits } from "./harmonize";
import { accentIn } from "./melodyFit";
import { barMap, type TimelineItem } from "./progression";

const { contextCand, transition, fitCost, notesAround, noiseOf, spansOf } = HARMONIZE_INTERNALS;

it("Test-Exporte der Harmonisierung nicht über theory/index", () => {
  expect("HARMONIZE_INTERNALS" in theory).toBe(false);
  expect(typeof theory.harmonize).toBe("function");
});
type Input = Parameters<typeof harmonize>[0];
type Seg = { from: number; to: number };

/** Kosten der besten Lösung (bzw. des Wegs `path`) ohne DP. */
function brute(input: Input, path?: { from: number; to: number; id: string }[]): number {
  const units = input.units;
  const n = units.length;
  const rules = VARIANT_RULES[input.variant];
  const free = !!input.free;
  const ends = spansOf(units, free);
  const segs: Seg[][] = [];
  const rec = (i: number, acc: Seg[]) => {
    if (i === n) return void segs.push([...acc]);
    for (let j = i; j < n; j++) if (ends[j].some((s) => s.from === i)) rec(j + 1, [...acc, { from: i, to: j + 1 }]);
  };
  if (path) segs.push(path.map((p) => ({ from: p.from, to: p.to })));
  else rec(0, []);
  const prev = input.prev ? contextCand(input.prev) : null;
  const next = input.next ? contextCand(input.next) : null;
  const seed = input.seed ?? 0;
  let best = Infinity;
  for (const seg of segs) {
    const lists = seg.map((s) => harmonyVocabulary(input.variant, units[s.from].key));
    const own = seg.map((s, si) => {
      const start = units[s.from].start;
      const end = units[s.to - 1].start + units[s.to - 1].beats;
      const notes = notesAround(input.notes, start, end);
      let rhythm = 0;
      if (free) {
        rhythm += s.from > 0 || prev ? CHANGE_AT[units[s.from].boundary] : 0;
        if (units[s.from].boundary < 3 && units.slice(s.from + 1, s.to).some((u) => u.boundary === 3)) rhythm += SYNCOPATED;
      }
      return lists[si].map((cand, k) => {
        const fits = melodyFitsOver(notes, [{ start, beats: end - start, chord: cand.chord, key: cand.key }], input.beatAt);
        let c = fitCost(fits, rules, start, cand.chord, cand.key).cost + cand.prior + rhythm;
        if (seed) c += noiseOf(seed, s.from, k) * rules.noise;
        if (input.atEnd && si === seg.length - 1 && !cand.final) c += rules.endOffTonic;
        if (next && si === seg.length - 1) c += transition(cand, next, rules);
        if (si === 0) c += prev ? transition(prev, cand, rules) : input.atStart && !cand.tonic ? rules.startOffTonic : 0;
        return c;
      });
    });
    if (path) {
      let acc = 0;
      let pk = -1;
      seg.forEach((_, si) => {
        const k = lists[si].findIndex((c) => c.id === path[si].id);
        if (k < 0) throw new Error(`nicht im Vorrat: ${path[si].id}`);
        acc += own[si][k] + (si ? transition(lists[si - 1][pk], lists[si][k], rules) : 0);
        pk = k;
      });
      return acc;
    }
    // vollständig (Kosten können negativ sein, keine Abkürzung)
    const go = (si: number, pk: number, acc: number) => {
      if (si === seg.length) return void (best = Math.min(best, acc));
      lists[si].forEach((cand, k) => go(si + 1, k, acc + own[si][k] + (si === 0 ? 0 : transition(lists[si - 1][pk], cand, rules))));
    };
    go(0, -1, 0);
  }
  return best;
}

const KEYS: Key[] = [
  { tonic: "C", scale: "major" }, { tonic: "A", scale: "minor" }, { tonic: "Eb", scale: "major" }, { tonic: "F#", scale: "minor" },
];
const METERS: Meter[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 2, den: 4 }];

describe("DP = Brute Force", () => {
  it("200 kleine Fälle: Minimum und Kosten des gefundenen Wegs", () => {
    const rnd = randomSource(4711);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
    let checked = 0;
    for (let c = 0; c < 200; c++) {
      const meter = pick(METERS);
      const key = pick(KEYS);
      const variant = pick(HARMONY_VARIANTS);
      const free = rnd() < 0.5;
      const barLen = meter.den === 4 ? meter.num : meter.num / 2;
      const items: TimelineItem[] = [{ id: "a", chord: null, beats: barLen }];
      const bars = barMap(items, meter);
      const units: HarmonyUnit[] = harmonyUnits(bars, 0, barLen, free ? "free" : rnd() < 0.5 ? "pulse" : "half", () => key);
      if (units.length > (variant === "plain" ? 5 : 3)) continue;
      // Melodie: Achtel bis Halbe, zufällig chromatisch (auch Reibungen und Nicht-Akkordtöne am Akkordanfang)
      const notes: { start: number; beats: number; pitch: number }[] = [];
      for (let t = 0; t < barLen - 1e-9;) {
        const len = Math.min(barLen - t, pick([0.5, 1, 1, 1.5, 2]));
        if (rnd() < 0.85) notes.push({ start: t, beats: len, pitch: 60 + Math.floor(rnd() * 14) });
        t += len;
      }
      const ctx = (): HarmonyContext | null =>
        rnd() < 0.4 ? { chord: makeChord(pick(["C", "G", "D", "F", "A"]), pick(["maj", "m", "7"] as const)), key } : null;
      const prev = ctx();
      const next = ctx();
      const input: Input = {
        notes, units, beatAt: accentIn(bars), variant, free, prev, next,
        atStart: !prev && rnd() < 0.5, atEnd: !next && rnd() < 0.5, seed: rnd() < 0.3 ? 1 + Math.floor(rnd() * 5) : 0,
      };
      const h = harmonize(input);
      expect(h.cost, JSON.stringify({ c, variant, free, units: units.length })).toBeCloseTo(brute(input), 6);
      const path = h.chords.map((hc) => ({
        from: units.findIndex((u) => Math.abs(u.start - hc.start) < 1e-9),
        to: units.findIndex((u) => Math.abs(u.start + u.beats - hc.start - hc.beats) < 1e-9) + 1,
        id: chordKey({ ...hc.chord, extensions: hc.chord.extensions.filter((e) => !hc.reason.options.includes(e)) }),
      }));
      expect(brute(input, path)).toBeCloseTo(h.cost, 6);
      checked++;
    }
    expect(checked).toBeGreaterThan(60);
  }, 120_000);
});
