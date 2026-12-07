import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { leadsheetLayout } from "../notation/layout";
import { voiceBar } from "../notation/leadsheet";
import { staffChord } from "../notation/staff";
import { insertItems, itemsInRange, normalizeKeys, type TimelineItem } from "../store/progression";
import { SCALES, buildPalette, keysEqual, normalizeKey, voiceChord, type Key } from "../theory";
import { keyAtBeat, keyChangesInRange } from "./keys";
import { progressionText, type TextFormat } from "./text";

const M44 = { num: 4, den: 4 } as const;

// Ausgaben mit Tonartwechseln: Leadsheet-Layout, Text-Export und MIDI-Tonartereignisse stimmen über zufällige Folgen
// überein.
const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
const ALL = SCALES.flatMap((s) => TONICS.map((t) => normalizeKey({ tonic: t, scale: s.id })));
const FORMATS: TextFormat[] = ["bars", "barsRoman", "list", "chordpro"];
const RUNS = 600;

describe("Fuzz: Ausgaben mit Tonartwechseln", () => {
  it("Takt-Tonarten, Doppelstriche, Hinweise in allen Text-Formaten und Tonartereignisse im Bereich passen zusammen", () => {
    const r = new Random(77);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    function seq(len: number, start: Key): TimelineItem[] {
      let k = start;
      const own: (Key | undefined)[] = [];
      const chords = [];
      for (let i = 0; i < len; i++) {
        const key = rnd(3) === 0 ? pick(ALL) : undefined;
        if (key) k = key;
        own.push(key);
        chords.push(pick(buildPalette(k, rnd(2) === 0).flatMap((row) => row.entries.map((e) => e.chord))));
      }
      return insertItems([], 0, chords, chords.map(() => 1 + rnd(7))).map((it, i) => (own[i] ? { ...it, key: own[i] } : it));
    }
    const fails: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const s0 = pick(ALL);
      const { items, startKey } = normalizeKeys(seq(1 + rnd(10), s0), s0);
      const layout = leadsheetLayout(items, M44, { key: startKey });
      const bars = layout.lines.flatMap((l) => l.bars);
      bars.forEach((b, i) => {
        if (!keysEqual(b.key, keyAtBeat(items, startKey, b.startBeat))) fails.push(`${n}: Takt ${i} Tonart`);
        if (i > 0 && !!b.keyFrom !== !keysEqual(b.key, bars[i - 1].key)) fails.push(`${n}: Takt ${i} keyFrom`);
        if (b.doubleEnd !== (i + 1 < bars.length && !keysEqual(bars[i + 1].key, b.key))) fails.push(`${n}: Takt ${i} Doppelstrich`);
        try {
          voiceBar(b, (ix, k) => staffChord(voiceChord(items[ix].chord!), k, items[ix].chord!));
        } catch (e) {
          fails.push(`${n}: voiceBar ${(e as Error).message}`);
        }
      });
      const marks = layout.keyMarks.filter(Boolean).length;
      for (const format of FORMATS) {
        for (const ascii of [false, true]) {
          const text = progressionText(items, startKey, M44, format, {
            ascii, chordpro: { title: "t", tempo: 90 }, keyChange: (k) => `→ ${k.tonic} ${k.scale}`,
          });
          const count = format === "chordpro" ? (text.match(/\{key:/g) ?? []).length - 1 : (text.match(ascii ? /->/g : /→/g) ?? []).length;
          if (count !== marks) fails.push(`${n}: ${format} ascii=${ascii}: ${count} Hinweise statt ${marks}`);
        }
      }
      // Loop-Bereich: Hinweise im Leadsheet = Tonartereignisse des MIDI-Exports (ohne das am Anfang)
      const total = items.reduce((s, i) => s + i.beats, 0);
      const a = rnd(total);
      const b = a + 1 + rnd(total - a);
      const part = leadsheetLayout(itemsInRange(items, a, b), M44, { key: keyAtBeat(items, startKey, a) });
      const changes = keyChangesInRange(items, startKey, a, b);
      if (part.keyMarks.filter(Boolean).length !== changes.length - 1) fails.push(`${n}: Bereich ${a}–${b}`);
    }
    expect(fails.slice(0, 10)).toEqual([]);
  }, 60_000);
});
