// Fuzz „harmonisierbare Melodien“: je Takt ein Hauptdreiklang, der in allen fünf Stufen vorkommt, die Melodie nur aus
// seinen Tönen (über die Taktgrenze gehaltene Töne nur, wenn sie auch zum nächsten Dreiklang gehören) – über alle
// Tonika-Schreibweisen × Dur/Moll × Taktarten, mit Taktartwechsel. Erwartet: keine Reibung in keiner Stufe (mit und
// ohne Abstand) und Schluss auf der Tonika.
import { describe, expect, it } from "vitest";
import {
  HARMONY_VARIANTS, KEY_TONICS, chordIntervals, chordSymbol, chroma, parseRomanSpelled, semitones, type HarmonizedChord, type Key,
} from "../theory";
import { meterPool, randomSource } from "../testing/harmonizeFuzz";
import { harmonizeItems, type HarmonyRhythm } from "./harmonize";
import { distributeNotes, type AbsNote } from "./melody";
import { melodyFrictions } from "./melodyFit";
import { barMap, normalizeChanges, totalBeats, type TimelineItem } from "./progression";

const MAJOR = ["I", "IV", "V", "vi", "ii"];
const MINOR = ["i", "iv", "V", "♭VI", "♭III"];
const RHYTHMS: HarmonyRhythm[] = ["bar", "half", "pulse", "free"];

describe("Fuzz: harmonisierbare Melodien", () => {
  it("400 Folgen × fünf Stufen: keine Reibung, Schluss auf der Tonika", () => {
    const rnd = randomSource(99);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
    const meters = meterPool();
    const fails: string[] = [];
    for (let c = 0; c < 400; c++) {
      const meter = pick(meters);
      const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"]) };
      const bars = 2 + Math.floor(rnd() * 7);
      const barLen = meter.den === 4 ? meter.num : meter.num / 2;
      let items: TimelineItem[] = Array.from({ length: bars }, (_, i) => ({ id: `b${i}`, chord: null, beats: barLen }));
      if (bars > 2 && rnd() < 0.3) {
        const at = 1 + Math.floor(rnd() * (bars - 1));
        const m = pick(meters);
        const len = m.den === 4 ? m.num : m.num / 2;
        items = items.map((it, i) => (i >= at ? { ...it, beats: len, ...(i === at ? { meter: m } : {}) } : it));
      }
      items = normalizeChanges(items, key, meter).items;
      const bm = barMap(items, meter);
      const tonic = key.scale === "major" ? "I" : "i";
      const romans = bm.map((_, i) => (i === 0 || i === bm.length - 1 ? tonic : pick(key.scale === "major" ? MAJOR : MINOR)));
      const pcsOf = (r: string) => {
        const ch = parseRomanSpelled(r, key)!;
        return chordIntervals(ch).map((iv) => (chroma(ch.root) + semitones(iv)) % 12);
      };
      const notes: AbsNote[] = [];
      let pitch = 64 + Math.floor(rnd() * 8);
      bm.forEach((bar, b) => {
        const pcs = pcsOf(romans[b]);
        let t = bar.start;
        const end = bar.start + bar.length;
        while (t < end - 1e-9) {
          let len = Math.min(end - t, pick([0.5, 1, 1, 1.5, 2]));
          if (t + len >= end - 1e-9 && b + 1 < bm.length && rnd() < 0.3) len += 1;
          let p = Math.max(55, Math.min(81, pitch + pick([-5, -3, -2, 0, 2, 3, 4])));
          let guard = 0;
          while (!pcs.includes(((p % 12) + 12) % 12) && guard++ < 12) p++;
          if (len > end - t + 1e-9 && !pcsOf(romans[b + 1]).includes(p % 12)) len = end - t;
          if (rnd() < 0.85) notes.push({ start: t, beats: len, pitch: p, velocity: 90 });
          pitch = p;
          t += len;
        }
      });
      const total = totalBeats(items);
      items = distributeNotes(items, notes.filter((n) => n.start < total));
      const rhythm = pick(RHYTHMS);
      const done: HarmonizedChord[][] = [];
      for (const variant of HARMONY_VARIANTS) {
        const tag = `#${c} ${variant} ${rhythm} ${meter.num}/${meter.den} ${key.tonic} ${key.scale} soll ${romans.join(" ")}`;
        const r = harmonizeItems(items, meter, key, 0, items.length - 1, { variant, rhythm, style: "jazzPop", avoid: [...done] });
        const r0 = harmonizeItems(items, meter, key, 0, items.length - 1, { variant, rhythm, style: "jazzPop" });
        const show = r.chords.map((h) => chordSymbol(h.chord)).join(" ");
        if (melodyFrictions(r.items, meter, key).byItem.flat().length) fails.push(`${tag}: Reibung mit Abstand → ${show}`);
        if (melodyFrictions(r0.items, meter, key).byItem.flat().length) fails.push(`${tag}: Reibung ohne Abstand`);
        if (!r.chords[r.chords.length - 1].reason.cadence) fails.push(`${tag}: Schluss nicht auf der Tonika → ${show}`);
        done.push(r.chords);
      }
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 600_000);
});
