import { Midi } from "@tonejs/midi";
import { describe, expect, it } from "vitest";
import { Random } from "../generator/random";
import { METERS, barBeats, groupingsFor, metersEqual, type Meter } from "../meter";
import { barSig, leadsheetLayout, slashUnits } from "../notation/layout";
import { voiceBar } from "../notation/leadsheet";
import { staffChord } from "../notation/staff";
import { insertItems, itemMeters, itemsInRange, normalizeChanges, type TimelineItem } from "../store/progression";
import { SCALES, buildPalette, normalizeKey, voiceChord, type Key } from "../theory";
import { buildEvents } from "../transport/events";
import { meterAtBeat, timeSigsInRange } from "./meters";
import { buildMidiFile } from "./midiFile";
import { progressionText, type TextFormat } from "./text";

// Ausgaben mit Takt- und Tonartwechseln: Leadsheet-Layout, Schrägstriche, Text-Export und MIDI-Time-Signatures über
// zufällige Folgen – keine NaN, Notenwerte füllen jeden Takt, Taktangaben an Wechseln und verkürzten Takten, Hinweise
// je Wechsel.
const TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const KEYS = SCALES.flatMap((s) => TONICS.map((t) => normalizeKey({ tonic: t, scale: s.id })));
const ALL_METERS: Meter[] = METERS.flatMap((m) => {
  const options = groupingsFor(m);
  return options.length > 1 ? options.map((groups) => ({ ...m, groups })) : [m];
});
const FORMATS: TextFormat[] = ["bars", "barsRoman", "list", "chordpro"];
const DURATIONS = new Set(["wd", "w", "hd", "h", "qd", "q", "8"]);
const VALUE: Record<string, number> = { wd: 6, w: 4, hd: 3, h: 2, qd: 1.5, q: 1, 8: 0.5 };
const RUNS = 500;

describe("Fuzz: Ausgaben mit Takt- und Tonartwechseln", () => {
  it("Layout, Schrägstriche, Text und MIDI passen zur Takt-Abbildung", () => {
    const r = new Random(606);
    const rnd = (n: number) => Math.floor(r.next() * n);
    const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];
    function seq(len: number, startKey: Key): TimelineItem[] {
      let k = startKey;
      const keys: (Key | undefined)[] = [];
      const meters: (Meter | undefined)[] = [];
      const chords = [];
      for (let i = 0; i < len; i++) {
        const key = rnd(4) === 0 ? pick(KEYS) : undefined;
        if (key) k = key;
        keys.push(key);
        meters.push(rnd(3) === 0 ? pick(ALL_METERS) : undefined);
        chords.push(pick(buildPalette(k, rnd(2) === 0).flatMap((row) => row.entries.map((e) => e.chord))));
      }
      // Längen in halben Vierteln (½ … 9), teils ganze Takte
      const beats = chords.map(() => (rnd(3) === 0 ? pick([2, 3, 3.5, 4, 4.5, 6]) : (1 + rnd(18)) / 2));
      return insertItems([], 0, chords, beats).map((it, i) => ({
        ...it, ...(keys[i] ? { key: keys[i] } : {}), ...(meters[i] ? { meter: meters[i] } : {}),
      }));
    }
    const fails: string[] = [];
    const fail = (s: string) => fails.length < 20 && fails.push(s);
    for (let n = 0; n < RUNS; n++) {
      const k0 = pick(KEYS);
      const m0 = pick(ALL_METERS);
      const { items, startKey, startMeter } = normalizeChanges(seq(1 + rnd(12), k0), k0, m0);
      const total = items.reduce((s, i) => s + i.beats, 0);
      // Wechsel in eine andere Taktart (ein Wechsel auf die geltende Taktart ist nur „Taktanfang hier“: verkürzter
      // Takt davor, aber kein Text-Hinweis)
      const metersOf = itemMeters(items, startMeter);
      const changes = items.filter((it, i) => i > 0 && it.meter && !metersEqual(it.meter, metersOf[i - 1])).length;
      const restarts = items.filter((it, i) => i > 0 && it.meter && metersEqual(it.meter, metersOf[i - 1])).length;

      // Leadsheet-Layout
      const layout = leadsheetLayout(items, startMeter, { key: startKey });
      const bars = layout.lines.flatMap((l) => l.bars);
      let at = 0;
      let sigs = 0;
      bars.forEach((bar, i) => {
        if (bar.startBeat !== at) fail(`${n}: Takt ${i} beginnt bei ${bar.startBeat} statt ${at}`);
        at += bar.length;
        const sig = barSig(bar);
        if (!Number.isInteger(sig.num) || (sig.num * 4) / sig.den !== bar.length) fail(`${n}: Takt ${i} Taktart ${sig.num}/${sig.den} ≠ Länge ${bar.length}`);
        if (!bar.short && bar.length !== barBeats(bar.meter)) fail(`${n}: Takt ${i} voller Takt mit Länge ${bar.length}`);
        let pos = 0;
        for (const e of bar.events) {
          if (e.startBeat !== pos) fail(`${n}: Takt ${i} Ereignis bei ${e.startBeat} statt ${pos}`);
          for (const p of e.parts) {
            const d = p.duration.replace(/r$/, "");
            if (!DURATIONS.has(d) || VALUE[d] !== p.beats || p.startBeat !== pos || Number.isNaN(p.beats)) {
              fail(`${n}: Takt ${i} Notenwert ${p.duration} (${p.beats}) bei ${p.startBeat}`);
            }
            pos += p.beats;
          }
        }
        if (pos !== bar.length) fail(`${n}: Takt ${i} Notenwerte ${pos} ≠ ${bar.length}`);
        for (const eighths of [true, false]) {
          const units = slashUnits(bar, { eighths });
          const sum = units.reduce((s, u) => s + u.beats, 0);
          if (sum !== bar.length || units.some((u) => !u.duration)) fail(`${n}: Takt ${i} Schrägstriche ${sum}`);
        }
        // Taktangabe: am Anfang, an Wechseln, an verkürzten Takten und danach (außer gleich der vorigen Angabe)
        const expected = i === 0
          || ((bar.short || bars[i - 1].short || !metersEqual(bar.meter, bars[i - 1].meter)) && !metersEqual(sig, barSig(bars[i - 1])));
        if (!!bar.timeSig !== expected) fail(`${n}: Takt ${i} Taktangabe ${!!bar.timeSig} statt ${expected}`);
        // (ein verkürzter Takt mit derselben Angabe wie der Vortakt, z. B. 3 Viertel nach 3/4, bekommt keine eigene)
        if (bar.timeSig) sigs++;
        try {
          voiceBar(bar, (ix, k) => staffChord(voiceChord(items[ix].chord!), k, items[ix].chord!));
        } catch (e) {
          fail(`${n}: voiceBar ${(e as Error).message}`);
        }
      });
      if (at < total || at - total >= barBeats(bars[bars.length - 1].meter)) fail(`${n}: Takte bis ${at}, Folge bis ${total}`);
      const shorts = bars.filter((b) => b.short).length;
      if (sigs > 1 + changes + restarts + 2 * shorts || sigs < 1 + changes - shorts) fail(`${n}: ${sigs} Taktangaben bei ${changes} Wechseln, ${shorts} verkürzt`);

      // Text-Export: Hinweise je Wechsel (+ Anfangstaktart, wenn nicht durchgehend 4/4), nie NaN
      const showStart = bars.some((b) => !metersEqual(b.meter, { num: 4, den: 4 }));
      for (const format of FORMATS) {
        for (const ascii of [false, true]) {
          const text = progressionText(items, startKey, startMeter, format, {
            ascii, chordpro: { title: "t", tempo: 90 }, keyChange: (k) => `→ ${k.tonic} ${k.scale}`,
          });
          if (/NaN|undefined/.test(text)) fail(`${n}: ${format} mit NaN/undefined`);
          if (ascii && /[^\x20-\x7e\n]/u.test(text)) fail(`${n}: ${format} nicht ASCII`);
          const hints = format === "chordpro"
            ? (text.match(/\{time:/g) ?? []).length - 1
            : (text.match(/(^|\s)\d+\/\d+( \(\d(\+\d)+\))?(?=\s|$)/gm) ?? []).length - (showStart ? 1 : 0);
          if (hints !== changes) fail(`${n}: ${format} ascii=${ascii}: ${hints} Taktart-Hinweise statt ${changes}`);
        }
      }

      // MIDI: Taktangaben wie im Leadsheet, auch für einen zufälligen Bereich
      const all = timeSigsInRange(items, startMeter, 0, total);
      const fromLayout = bars.filter((b) => b.timeSig).map((b) => b.startBeat);
      if (all.map((x) => x.time).join() !== fromLayout.join()) fail(`${n}: MIDI ${all.map((x) => x.time)} ≠ Leadsheet ${fromLayout}`);
      const a = rnd(Math.max(1, Math.floor(total)));
      const b = Math.min(total, a + 0.5 + rnd(Math.max(1, total - a)));
      const part = leadsheetLayout(itemsInRange(items, a, b), meterAtBeat(items, startMeter, a));
      const partSigs = part.lines.flatMap((l) => l.bars).filter((x) => x.timeSig).map((x) => x.startBeat);
      const range = timeSigsInRange(items, startMeter, a, b);
      if (range.map((x) => x.time).join() !== partSigs.filter((t) => t < b - a || t === 0).join()) {
        fail(`${n}: Bereich ${a}–${b}: MIDI ${range.map((x) => x.time)} ≠ ${partSigs}`);
      }
      const bytes = buildMidiFile(buildEvents(items), {
        bpm: 100, start: a, end: b, name: "f", trackNames: { chord: "c", bass: "b" }, timeSigs: range,
      });
      const back = new Midi(bytes).header.timeSignatures;
      const ppq = new Midi(bytes).header.ppq;
      if (back.map((x) => `${x.ticks}:${x.timeSignature.join("/")}`).join() !== range.map((x) => `${Math.round(x.time * ppq)}:${x.sig.num}/${x.sig.den}`).join()) {
        fail(`${n}: MIDI wieder eingelesen abweichend`);
      }
    }
    expect(fails).toEqual([]);
  }, 60_000);
});
