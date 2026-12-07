import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { insertItem, type TimelineItem } from "../store/progression";
import { buildEvents } from "../transport/events";
import { expandVoiceGrid, makePattern, makeSteps, toggleGridCell, type Pattern } from "./model";
import { presetCopy } from "./presets";
import { bassNote, patternStepAt, renderEvents } from "./render";
import { barMap } from "../store/progression";
import type { Meter } from "../meter";

function timeline(...defs: [string, number, string?][]): TimelineItem[] {
  let items: TimelineItem[] = [];
  for (const [root, beats, patternId] of defs) {
    items = insertItem(items, items.length, makeChord(root, "maj"), beats);
    if (patternId) items[items.length - 1] = { ...items[items.length - 1], patternId };
  }
  return items;
}

function render(items: TimelineItem[], patterns: Pattern[], extra: { bpm?: number; seed?: number; meter?: Meter } = {}) {
  return renderEvents(items, {
    patterns, defaultPatternId: patterns[0].id, bpm: extra.bpm ?? 120, seed: extra.seed ?? 1, meter: extra.meter,
  });
}

const times = (ev: { time: number }[]) => [...new Set(ev.map((e) => +e.time.toFixed(4)))];

describe("renderEvents", () => {
  it("entspricht mit „Liegend“ den Blockakkorden ohne Pattern", () => {
    const items = timeline(["C", 4], ["G", 2]);
    const ev = render(items, [presetCopy("hold")]);
    const strip = (x: { midi: number; time: number; duration: number }[]) =>
      x.map((e) => [e.midi, +e.time.toFixed(4), +e.duration.toFixed(4)]).sort();
    expect(strip(ev)).toEqual(strip(buildEvents(items)));
    expect(ev.every((e) => e.part === "chord")).toBe(true);
  });
  it("schlägt Viertel an und hält bis zum nächsten Anschlag", () => {
    const ev = render(timeline(["C", 2]), [presetCopy("quarters")]);
    expect(times(ev)).toEqual([0, 1]);
    expect(ev[0].duration).toBeCloseTo(0.98);
  });
  it("läuft im globalen Raster über Akkordwechsel", () => {
    // Charleston: Schritte 0 und 6; zweiter Akkord beginnt bei Beat 1 (Schritt 4) → Anker, dann Schritt 6.
    const ev = render(timeline(["C", 1], ["F", 3]), [presetCopy("charleston")]);
    expect(times(ev)).toEqual([0, 1, 1.5]);
  });
  it("lässt ohne Anker den Akkordbeginn frei", () => {
    const ev = render(timeline(["C", 4]), [presetCopy("offbeat")]);
    expect(times(ev)).toEqual([0.5, 1.5, 2.5, 3.5]);
  });
  it("nutzt das Pattern eines Akkords statt des Standards", () => {
    const quarters = presetCopy("quarters");
    const ev = render(timeline(["C", 4], ["F", 4, quarters.id]), [presetCopy("hold"), quarters]);
    expect(times(ev)).toEqual([0, 4, 5, 6, 7]);
  });
  it("arpeggiert und startet bei jedem Akkord neu", () => {
    const ev = render(timeline(["C", 1], ["F", 1]), [presetCopy("arpUp16")]);
    expect(ev.map((e) => e.midi)).toEqual([60, 64, 67, 60, 65, 69, 72, 65]);
  });
  it("arpeggiert auf und ab ohne doppelte Umkehrpunkte", () => {
    const p = makePattern("x", { mode: "arpUpDown", steps: makeSteps(16, [0, 1, 2, 3, 4]) });
    expect(render(timeline(["C", 2]), [p]).map((e) => e.midi)).toEqual([60, 64, 67, 64, 60]);
  });
  it("versetzt die Töne beim Strum", () => {
    const p = makePattern("x", { mode: "strum", steps: makeSteps(16, [0]) });
    const ev = render(timeline(["C", 4]), [p], { bpm: 120 });
    expect(ev.map((e) => +e.time.toFixed(3))).toEqual([0, 0.03, 0.06]);
  });
  it("schlägt Blockakkorde bei Gitarren-Sounds als Strum an", () => {
    const ev = renderEvents(timeline(["C", 4]), {
      patterns: [presetCopy("whole")], defaultPatternId: "", bpm: 120, seed: 1, strumBlocks: true,
    });
    expect(ev.map((e) => +e.time.toFixed(3))).toEqual([0, 0.03, 0.06]);
  });
  it("verzögert ungerade Schritte mit Swing", () => {
    const p = { ...makePattern("x", { steps: makeSteps(16, [0, 1]) }), swing: 0.5 };
    expect(times(render(timeline(["C", 1]), [p]))).toEqual([0, 0.375]);
  });
  it("humanisiert deterministisch", () => {
    const p = { ...presetCopy("eighths"), humanize: { timingMs: 20, velocityPct: 20 } };
    const items = timeline(["C", 4]);
    const a = render(items, [p], { seed: 7 });
    expect(render(items, [p], { seed: 7 })).toEqual(a);
    expect(render(items, [p], { seed: 8 })).not.toEqual(a);
    expect(a.every((e) => e.time >= 0 && e.velocity > 0 && e.velocity <= 1)).toBe(true);
  });
  it("spielt Stimmenraster mit Bass und lässt fehlende Stimmen stumm", () => {
    let p = expandVoiceGrid(makePattern("x", { steps: makeSteps(16, [0]) }), 4);
    p = toggleGridCell(p, "bass", 0);
    const ev = render(timeline(["C", 4]), [p]);
    expect(ev.filter((e) => e.part === "bass").map((e) => e.midi)).toEqual([48]);
    expect(ev.filter((e) => e.part === "chord").map((e) => e.midi)).toEqual([60, 64, 67]);
  });
  it("setzt den Anker im Raster auf alle Stimmen", () => {
    const p = expandVoiceGrid(makePattern("x", { steps: makeSteps(16, [4]) }), 3);
    expect(times(render(timeline(["C", 2]), [p]))).toEqual([0, 1]);
  });
  it("nutzt eigene Töne als Stimmen", () => {
    let items = timeline(["C", 4]);
    items = [{ ...items[0], chord: { ...items[0].chord!, customNotes: [55, 62] } }];
    expect(render(items, [presetCopy("hold")]).map((e) => e.midi)).toEqual([55, 62]);
  });
  it("humanisiert ohne Überlappung gleicher Töne und ohne verlorene Anschläge", () => {
    const p = { ...makePattern("x", { steps: makeSteps(16, [...Array(16).keys()]) }), humanize: { timingMs: 30, velocityPct: 0 } };
    const items = timeline(["C", 4], ["F", 4]);
    for (let seed = 1; seed <= 200; seed++) {
      const ev = render(items, [p], { bpm: 120, seed });
      expect(ev).toHaveLength(32 * 3);
      const byPitch = new Map<number, typeof ev>();
      for (const e of ev) byPitch.set(e.midi, [...(byPitch.get(e.midi) ?? []), e]);
      for (const list of byPitch.values()) {
        list.sort((a, b) => a.time - b.time);
        for (let i = 1; i < list.length; i++) {
          expect(list[i].time).toBeGreaterThanOrEqual(list[i - 1].time + list[i - 1].duration - 1e-9);
        }
      }
      expect(ev.every((e) => e.duration > 0)).toBe(true);
    }
  });
  it("spielt den Slash-Bass im Raster nur als Bass, nicht doppelt in den Stimmen", () => {
    let p = expandVoiceGrid(makePattern("x", { steps: makeSteps(16, [0]) }), 1);
    p = toggleGridCell(p, "bass", 0);
    let items = timeline(["C", 4]);
    items = [{ ...items[0], chord: makeChord("C", "maj", { bass: "E" }) }];
    const ev = render(items, [p]);
    const bass = ev.filter((e) => e.part === "bass").map((e) => e.midi);
    expect(bass).toHaveLength(1);
    expect(bass[0] % 12).toBe(4);
    expect(bass[0]).toBeLessThan(60);
    expect(ev.filter((e) => e.part === "chord").map((e) => e.midi)).toEqual([60]);
  });
  it("spielt den Slash-Bass im Blockmodus als Teil des Akkords", () => {
    let items = timeline(["C", 4]);
    items = [{ ...items[0], chord: makeChord("C", "maj", { bass: "E" }) }];
    expect(render(items, [presetCopy("hold")]).map((e) => e.midi)).toEqual([52, 60, 64, 67]);
  });
  it("staucht den Strum, damit alle Töne in kurze Anschläge passen", () => {
    const p = makePattern("x", { mode: "strum", steps: makeSteps(16, [...Array(16).keys()]) });
    let items = timeline(["C", 4]);
    items = [{ ...items[0], chord: { ...items[0].chord!, customNotes: [40, 45, 50, 55, 59, 64] } }];
    const ev = render(items, [p], { bpm: 240 });
    expect(ev).toHaveLength(16 * 6);
    expect(ev.every((e) => e.duration > 0)).toBe(true);
  });
  it("setzt den Anker auf die Stimmen, auch wenn nur der Bass auf dem ersten Schritt liegt", () => {
    let p = expandVoiceGrid(makePattern("x", { steps: makeSteps(16, [4]) }), 3);
    p = toggleGridCell(p, "bass", 0);
    const ev = render(timeline(["C", 2]), [p]);
    expect(times(ev.filter((e) => e.part === "chord"))).toEqual([0, 1]);
    expect(ev.filter((e) => e.part === "chord" && e.time === 0).map((e) => e.midi)).toEqual([60, 64, 67]);
  });
  it("fällt ohne passendes Pattern auf „Liegend“ zurück", () => {
    const ev = renderEvents(timeline(["C", 4]), { patterns: [], defaultPatternId: "x", bpm: 120, seed: 1 });
    expect(ev).toHaveLength(3);
  });
});

describe("renderEvents mit Taktarten", () => {
  const M34: Meter = { num: 3, den: 4 };
  const withMeter = (items: TimelineItem[], i: number, meter: Meter) => items.map((it, k) => (k === i ? { ...it, meter } : it));
  const hits = (ev: { time: number; velocity: number }[]) =>
    [...new Map(ev.map((e) => [+e.time.toFixed(4), +e.velocity.toFixed(2)])).entries()];

  it("Takt kürzer als der Pattern-Takt: abgeschnitten, jeder Takt beginnt das Pattern neu", () => {
    // Viertel (4/4, Schritte 0 4 8 12) in 3/4: Schritt 12 fällt weg, Beat 3 ist wieder Schritt 0 (betont).
    const ev = render(timeline(["C", 6]), [presetCopy("quarters")], { meter: M34 });
    expect(hits(ev)).toEqual([[0, 0.9], [1, 0.8], [2, 0.85], [3, 0.9], [4, 0.8], [5, 0.85]]);
  });
  it("Takt länger als der Pattern-Takt: das Pattern beginnt im Rest von vorn", () => {
    const waltz = makePattern("w", { meter: M34, steps: makeSteps(12, [0, 4, 8], { 0: 0.9, 4: 0.5, 8: 0.5 }) });
    const ev = render(timeline(["C", 8]), [waltz]);
    expect(hits(ev)).toEqual([[0, 0.9], [1, 0.5], [2, 0.5], [3, 0.9], [4, 0.9], [5, 0.5], [6, 0.5], [7, 0.9]]);
  });
  it("Taktartwechsel mitten im Pattern: der Wechselakkord beginnt einen Takt (verkürzter Takt davor)", () => {
    const items = withMeter(timeline(["C", 2], ["F", 6]), 1, M34);
    const ev = render(items, [presetCopy("quarters")]);
    expect(hits(ev)).toEqual([[0, 0.9], [1, 0.8], [2, 0.9], [3, 0.8], [4, 0.85], [5, 0.9], [6, 0.8], [7, 0.85]]);
  });
  it("mehrtaktige Patterns zählen die Takte ab dem letzten Taktartwechsel", () => {
    const two = makePattern("2", { meter: M34, bars: 2, steps: makeSteps(24, [0, 12], { 0: 0.9, 12: 0.4 }) });
    const items = withMeter(timeline(["C", 4], ["F", 9]), 1, M34);
    const ev = render(items, [two]);
    // 4/4-Takt: Schritte 0–11 = Pattern-Takt 1, Rest (Beat 3) von vorn; ab Beat 4 Takte in 3/4: 1, 2, 1.
    expect(hits(ev)).toEqual([[0, 0.9], [3, 0.9], [4, 0.9], [7, 0.4], [10, 0.9]]);
  });
  it("ohne Wechsel zählen mehrtaktige Patterns ab Beat 0 wie bisher (4/4)", () => {
    const ev = render(timeline(["C", 4], ["F", 4]), [presetCopy("bossa")]);
    // Anker bei Beat 4 (F ohne Anschlag auf Schritt 16).
    expect(times(ev)).toEqual([0, 0.75, 1.5, 2.5, 3, 4, 4.5, 5.5, 6, 6.75, 7.5]);
  });
  it("Taktanfänge auf halben Vierteln (nach 7/8) treffen das 16tel-Raster", () => {
    const items = withMeter(timeline(["C", 7], ["F", 3]), 1, M34);
    const ev = render(items, [presetCopy("quarters")], { meter: { num: 7, den: 8 } });
    // 7/8 (3½ Viertel): Schritte 0 4 8 12 → Beats 0 1 2 3, dann ab 3,5: 3,5 4,5 5,5; Wechsel bei 7: 7 8 9.
    expect(times(ev)).toEqual([0, 1, 2, 3, 3.5, 4.5, 5.5, 6.5, 7, 8, 9]);
  });
  it("Playhead-Schritt an einer Position folgt der Takt-Abbildung", () => {
    const items = withMeter(timeline(["C", 2], ["F", 6]), 1, M34);
    const bars = barMap(items, { num: 4, den: 4 });
    const q = presetCopy("quarters");
    expect([0, 1.25, 2, 3.5, 5].map((b) => patternStepAt(b, q, bars))).toEqual([0, 5, 0, 6, 0]);
    expect(patternStepAt(1, q, [])).toBe(4);
  });
  it("Fuzz: jede Eins der Takt-Abbildung wird angeschlagen, sonst nur Akkordanfänge (zufällige Folgen mit Wechseln)", () => {
    let seed = 11;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const METERS_ = [{ num: 3, den: 4 }, { num: 4, den: 4 }, { num: 5, den: 8 }, { num: 6, den: 8 }, { num: 7, den: 8, groups: [3, 2, 2] }, { num: 12, den: 8 }] as Meter[];
    const whole = presetCopy("whole");
    for (let run = 0; run < 200; run++) {
      let items: TimelineItem[] = [];
      for (let i = 0; i < 1 + Math.floor(rand() * 8); i++) {
        items = insertItem(items, items.length, makeChord("C", "maj"), 0.5 + Math.floor(rand() * 16) / 2);
        if (i > 0 && rand() < 0.4) items[i] = { ...items[i], meter: METERS_[Math.floor(rand() * METERS_.length)] };
      }
      const start = METERS_[Math.floor(rand() * METERS_.length)];
      const ev = renderEvents(items, { patterns: [whole], defaultPatternId: whole.id, bpm: 120, seed: 1, meter: start });
      const bars = barMap(items, start);
      const total = items.reduce((a, b) => a + b.beats, 0);
      const chordStarts = new Set<number>();
      let t = 0;
      for (const it of items) {
        chordStarts.add(t);
        t += it.beats;
      }
      const got = times(ev);
      // „Ganze“ (4/4, Schritt 0): jede Eins; in längeren Takten (12/8, 6 Viertel) beginnt das Pattern im Rest von vorn.
      const ones = bars.flatMap((b) => (b.length > 4 ? [b.start, b.start + 4] : [b.start])).filter((x) => x < total);
      const expected = [...new Set([...ones, ...chordStarts])].sort((a, b) => a - b);
      expect(got).toEqual(expected);
    }
  });
  it("„Liegend“ ist taktartunabhängig", () => {
    const ev = render(timeline(["C", 7]), [presetCopy("hold")], { meter: { num: 7, den: 8 } });
    expect(ev).toHaveLength(3);
    expect(ev.every((e) => e.time === 0 && e.duration > 6.9)).toBe(true);
  });
});

describe("bassNote", () => {
  it("liegt mindestens eine Oktave unter dem Akkord und respektiert Slash-Bass und Untergrenze", () => {
    expect(bassNote([60, 64, 67], makeChord("C", "maj"))).toBe(48);
    // Umkehrung: C direkt unter E4 wäre 60 (nur 4 Halbtöne) → eine Oktave tiefer.
    expect(bassNote([64, 67, 72], makeChord("C", "maj", { inversion: 1 }))).toBe(48);
    // Slash-Bass E: E3 (52) läge nur 8 Halbtöne unter C4 → E2 (40).
    expect(bassNote([60, 64, 67], makeChord("C", "maj", { bass: "E" }))).toBe(40);
    // Untergrenze: C1 (24) < MIN_BASS → C2 (36), dann im Einklang mit dem tiefsten Akkordton.
    expect(bassNote([36, 40, 43], makeChord("C", "maj"))).toBe(36);
  });
});
