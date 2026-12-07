import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { METERS, metersEqual, type Meter } from "../meter";
import { insertItems, itemMeters, normalizeChanges, replaceItems, withMeters, type TimelineItem } from "../store/progression";
import { makeChord, type Key } from "../theory";
import { rangePreview } from "./rangePreview";

// Vorschau der Reharmonisierung: Akkord davor, Variante, Akkord danach – mit den Taktartwechseln, die das Übernehmen
// (`replaceRange` → `replaceItems`) setzt. Vorschau = Übernehmen.
const M44: Meter = { num: 4, den: 4 };
const M34: Meter = { num: 3, den: 4 };
const C: Key = { tonic: "C", scale: "major" };

function seq(spec: [string, number, Meter?][]): TimelineItem[] {
  const items = insertItems([], 0, spec.map(([r]) => makeChord(r, "maj")), spec.map(([, b]) => b));
  return items.map((it, i) => (spec[i][2] ? { ...it, meter: spec[i][2] } : it));
}

/** Geltende Taktart je Akkord der Vorschau gegen das Ergebnis des Übernehmens (gleiches Fenster). */
function check(items: TimelineItem[], start: Meter, from: number, to: number, chords: string[], beats: number[]) {
  const p = rangePreview(items, start, from, to, chords.map((r) => makeChord(r, "m")), beats);
  const result = normalizeChanges(replaceItems(items, from, to, chords.map((r) => makeChord(r, "m")), beats), C, start);
  const lo = Math.max(0, from - 1);
  const window = itemMeters(result.items, result.startMeter).slice(lo, lo + p.chords.length);
  const previewItems = withMeters(insertItems([], 0, p.chords, p.beats), p.meters);
  return { p, window, preview: itemMeters(previewItems, p.meter) };
}

describe("rangePreview: Vorschau der Reharmonisierung mit Taktartwechseln", () => {
  it("Wechsel im Bereich gehen wie beim Übernehmen nach Startzeit auf die Variante über", () => {
    const items = seq([["A", 4], ["B", 2], ["C", 2, M34], ["D", 3], ["E", 4, M44]]);
    const { p, window, preview } = check(items, M44, 1, 3, ["X", "Y"], [4, 3]);
    expect(p.chords.map((c) => c!.root)).toEqual(["A", "X", "Y", "E"]);
    expect(p.beats).toEqual([4, 4, 3, 4]);
    expect(p.meter).toEqual(M44);
    expect(p.meters).toEqual([undefined, M34, undefined, M44]);
    expect(p.fixedTail).toBe(1);
    expect(preview).toEqual(window);
  });
  it("Bereich am Anfang: Taktart des ersten Variantenakkords als Start der Vorschau", () => {
    const items = seq([["A", 2], ["B", 3, M34], ["C", 4]]);
    const { p, window, preview } = check(items, M44, 0, 1, ["X"], [5]);
    expect(p.chords.map((c) => c!.root)).toEqual(["X", "C"]);
    expect(p.meter).toEqual(M34);
    expect(preview).toEqual(window);
  });
  it("Fuzz: Vorschau-Taktarten = Taktarten nach dem Übernehmen", () => {
    const r = new Random(31);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    for (let n = 0; n < 500; n++) {
      const len = 1 + rnd(8);
      const spec: [string, number, Meter?][] = Array.from({ length: len }, () => ["C", (1 + rnd(12)) / 2, rnd(3) === 0 ? pick(METERS) : undefined]);
      const items = normalizeChanges(seq(spec), C, pick(METERS));
      const from = rnd(len);
      const to = from + rnd(len - from);
      const count = 1 + rnd(4);
      const { window, preview } = check(
        items.items, items.startMeter, from, to, Array.from({ length: count }, () => "D"), Array.from({ length: count }, () => (1 + rnd(8)) / 2),
      );
      expect(preview.every((m, i) => metersEqual(m, window[i])), `${n}`).toBe(true);
    }
  });
});

// Vorschau spielt die Wechsel wirklich (Quelltext; services und Panel brauchen Audio).
const SRC = import.meta.glob<string>(["/src/services.svelte.ts", "/src/ui/ReharmPanel.svelte"], { query: "?raw", import: "default", eager: true });
const src = (path: string) => SRC[path] ?? "";
describe("Reharmonisierung: Vorschau mit Taktartwechseln", () => {
  it("playChords setzt die Wechsel je Akkord, das Panel übergibt sie aus rangePreview", () => {
    expect(src("/src/services.svelte.ts")).toContain("withMeters(insertItems([], 0, voiced, beats), meters)");
    const panel = src("/src/ui/ReharmPanel.svelte");
    expect(panel).toContain("rangePreview(");
    expect(panel).toMatch(/togglePreview\(previewId\(v\), p\.chords, p\.beats, null, p\.fixedTail, p\.meter, p\.meters, \{ at: range\.from, remove: range\.to - range\.from \+ 1 \}\)/);
  });
});
