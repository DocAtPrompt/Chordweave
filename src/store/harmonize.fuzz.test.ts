// Fuzz der Harmonisierung in der Folge: Invarianten von harmonizeItems über Zufallsfolgen (alle Tonika-Schreibweisen
// × Skalen × Taktarten, Tonart-/Taktartwechsel, verkürzte Takte, N.C., festgenagelte Akkorde, Melodien mit Pausen,
// Auftakt und über Taktgrenzen gehaltenen Tönen), alle fünf Stufen mit Abstand wie im Reiter.
import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import { HARMONY_VARIANTS, chroma, type HarmonizedChord, type Key } from "../theory";
import { randomProject, randomSource } from "../testing/harmonizeFuzz";
import { harmonizeItems, melodySpan, type HarmonyRhythm } from "./harmonize";
import { absoluteNotes } from "./melody";
import { barMap, itemKeys, normalizeChanges, startBeats, totalBeats, type TimelineItem } from "./progression";

const RHYTHMS: HarmonyRhythm[] = ["bar", "half", "pulse", "free"];
const EPS = 1e-9;

/** Geltende Tonart (Tonklasse, Schreibweise, Skala) an den Zeitpunkten. */
function keyTimeline(items: TimelineItem[], key: Key, points: number[]): string[] {
  const keys = itemKeys(items, key);
  const starts = startBeats(items);
  return points.map((t) => {
    let k = keys[0];
    for (let i = 0; i < items.length && starts[i] <= t + EPS; i++) k = keys[i];
    return `${chroma(k.tonic)}:${k.tonic}:${k.scale}`;
  });
}
const barsOf = (items: TimelineItem[], meter: Meter) =>
  barMap(items, meter).map((b) => `${b.start}/${b.length}/${b.meter.num}/${b.meter.den}/${(b.meter.groups ?? []).join("+")}`);
const withoutIds = (items: TimelineItem[]) => JSON.stringify(items.map((i) => ({ ...i, id: "" })));

describe("Fuzz harmonizeItems: Invarianten", () => {
  it("400 Zufallsfolgen × fünf Stufen: Takt-Abbildung, Tonarten, Melodie, Länge und Kontext bleiben, Anzeige = Folge", () => {
    const rnd = randomSource(20261029);
    const fails: Record<string, string[]> = {};
    const fail = (k: string, msg: string) => ((fails[k] ??= []).length < 4 ? fails[k].push(msg) : 0);
    for (let c = 0; c < 400; c++) {
      const { items, key, meter } = randomProject(rnd);
      const span = melodySpan(items);
      if (!span) continue;
      let from = span.from;
      let to = span.to;
      if (rnd() < 0.4) {
        from = Math.floor(rnd() * items.length);
        to = from + Math.floor(rnd() * (items.length - from));
      }
      const rhythm = RHYTHMS[Math.floor(rnd() * RHYTHMS.length)];
      const keepPinned = rnd() < 0.7;
      const done: HarmonizedChord[][] = [];
      const total = totalBeats(items);
      const points = [...new Set([...startBeats(items), ...Array.from({ length: Math.ceil(total * 2) }, (_, i) => i / 2)])].filter((p) => p < total);
      const keysBefore = keyTimeline(items, key, points);
      const barsBefore = barsOf(items, meter).join(" ");
      const notesBefore = JSON.stringify(absoluteNotes(items));
      for (const variant of HARMONY_VARIANTS) {
        const tag = `#${c} ${variant} ${rhythm} ${meter.num}/${meter.den} ${key.tonic} ${key.scale} [${from},${to}]`;
        const opts = { variant, rhythm, style: "jazzPop" as const, avoid: [...done], keepPinned };
        const r = harmonizeItems(items, meter, key, from, to, opts);
        if (withoutIds(r.items) !== withoutIds(harmonizeItems(items, meter, key, from, to, opts).items)) fail("deterministisch", tag);
        if (Math.abs(totalBeats(r.items) - total) > EPS) fail("Länge", `${tag}: ${total} → ${totalBeats(r.items)}`);
        if (JSON.stringify(absoluteNotes(r.items)) !== notesBefore) fail("Melodie", tag);
        const norm = normalizeChanges(r.items, key, meter);
        const barsAfter = barsOf(norm.items, norm.startMeter).join(" ");
        if (barsAfter !== barsBefore) fail("Takt-Abbildung", `${tag}\n  vorher ${barsBefore}\n  nachher ${barsAfter}`);
        const keysAfter = keyTimeline(norm.items, norm.startKey, points);
        const diff = points.findIndex((_, i) => keysAfter[i] !== keysBefore[i]);
        if (diff >= 0) fail("Tonart", `${tag}: an ${points[diff]} ${keysBefore[diff]} → ${keysAfter[diff]}`);
        for (const it of r.items) if (it.beats < 0.5 - EPS || Math.abs(it.beats * 2 - Math.round(it.beats * 2)) > EPS) fail("Raster", `${tag}: ${it.beats}`);
        if (r.items.length > 512) fail("512", tag);
        for (let i = 0; i < from; i++) if (JSON.stringify(r.items[i].chord) !== JSON.stringify(items[i].chord)) fail("davor", `${tag} @${i}`);
        for (let k = 1; k <= items.length - 1 - to; k++) {
          if (JSON.stringify(r.items[r.items.length - k].chord) !== JSON.stringify(items[items.length - k].chord)) fail("danach", `${tag} @-${k}`);
        }
        if (keepPinned) {
          const kept = r.items.filter((i) => i.chord?.pinned).map((i) => JSON.stringify(i.chord));
          for (const p of items.slice(from, to + 1).filter((i) => i.chord?.pinned)) if (!kept.includes(JSON.stringify(p.chord))) fail("festgenagelt", tag);
        }
        // Anzeige = Folge: die angezeigten Akkorde stehen genau so in der Folge
        const shown = r.chords.map((h) => JSON.stringify(h.chord.extensions) + h.chord.root + h.chord.quality);
        const placed = r.items.slice(r.from, r.to + 1)
          .filter((i) => i.chord && !(keepPinned && i.chord.pinned))
          .map((i) => JSON.stringify(i.chord!.extensions) + i.chord!.root + i.chord!.quality);
        if (shown.join(" ") !== placed.join(" ")) fail("Anzeige", `${tag}: ${shown.join(" ")} ≠ ${placed.join(" ")}`);
        done.push(r.chords);
      }
    }
    expect(fails).toEqual({});
  }, 600_000);
});
