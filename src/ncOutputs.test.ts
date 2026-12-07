// N.C. in den reinen Verbrauchern: Wiedergabe/Export-Ereignisse, Text-Export, Leadsheet-Aufteilung, Beschriftung,
// Reharmonisierung.
import { describe, expect, it } from "vitest";
import { makeChord, reharmonize, reharmonizeSlots, type Chord, type Key } from "./theory";
import type { Meter } from "./meter";
import { insertItems, type TimelineItem } from "./store/progression";
import { presetCopy } from "./pattern/presets";
import { expandVoiceGrid } from "./pattern/model";
import { renderEvents } from "./pattern/render";
import { buildEvents } from "./transport/events";
import { progressionText } from "./export/text";
import { leadsheetLabels, leadsheetLayout, slashUnits, symbolStrip, voiceBar } from "./notation";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const M44: Meter = { num: 4, den: 4 };
const plain = { ascii: false };
/** Folge aus [Grundton bzw. "nc", Länge]. */
const seq = (...spec: [string, number][]): TimelineItem[] =>
  insertItems([], 0, spec.map(([r]) => (r === "nc" ? null : makeChord(r, "maj"))), spec.map(([, b]) => b)).map((it, i) => ({ ...it, id: `i${i}` }));

describe("Wiedergabe und Export: N.C. klingt stumm", () => {
  it("keine Ereignisse am N.C.; die Akkorde danach liegen wie mit einem Akkord an seiner Stelle (Taktraster läuft weiter)", () => {
    const grid = expandVoiceGrid(presetCopy("bossa"));
    const opts = { patterns: [grid], defaultPatternId: grid.id, bpm: 120, seed: 1, meter: M44 };
    const withNc = renderEvents(seq(["C", 4], ["nc", 3], ["G", 5]), opts);
    const withF = renderEvents(seq(["C", 4], ["F", 3], ["G", 5]), opts);
    expect(withNc.filter((e) => e.time >= 4 && e.time < 7)).toEqual([]);
    expect(withNc.filter((e) => e.time >= 7)).toEqual(withF.filter((e) => e.time >= 7));
    expect(buildEvents(seq(["nc", 4], ["C", 4])).every((e) => e.time === 4)).toBe(true);
  });
});

describe("Text-Export: „N.C.“ in allen Formaten", () => {
  const items = seq(["C", 4], ["nc", 4], ["G", 1], ["nc", 3]);
  it("Takte, Takte mit Stufen, Liste, ChordPro", () => {
    expect(progressionText(items, C, M44, "bars", plain)).toBe("| C | N.C. | G N.C. / / |");
    expect(progressionText(items, C, M44, "barsRoman", plain)).toBe("| C | N.C. | G N.C. / / |\n  I          V");
    expect(progressionText(items, C, M44, "list", plain)).toBe("C N.C. G N.C.");
    expect(progressionText(items, C, M44, "chordpro", plain).split("\n").at(-1)).toBe("| [C] / / / | [N.C.] / / / | [G] [N.C.] / / |");
  });
});

describe("Leadsheet: N.C. mit Pausen und Symbol", () => {
  it("Ereignisse eines N.C. sind Pausen (nc), Schrägstriche entfallen, Symbol am Anfang", () => {
    const items = seq(["C", 2], ["nc", 6]).map((it, i) => (i === 1 ? { ...it, key: G } : it));
    const layout = leadsheetLayout(items, M44, { key: C });
    const [b0, b1] = layout.lines[0].bars;
    const nc = b0.events[1];
    expect(nc).toMatchObject({ kind: "chord", itemIndex: 1, start: true, nc: true });
    expect(nc.parts.every((p) => p.duration.endsWith("r") && !p.tie)).toBe(true);
    expect(slashUnits(b0).map((u) => [u.itemIndex, u.rest, !!u.nc])).toEqual([[0, false, false], [null, false, false], [1, true, true], [null, true, true]]);
    expect(b1.events[0]).toMatchObject({ itemIndex: 1, start: false, nc: true });
    // N.C. trägt den Tonartwechsel wie ein Akkord
    expect(layout.keyMarks).toEqual([null, G]);
    expect(b1.key).toEqual(G);
    const voiced = voiceBar(b0, () => ({ treble: [], bass: [] }));
    expect(voiced[1].parts.every((p) => p.staff === null)).toBe(true);
  });
  it("Griffbild-Leiste ohne N.C., keine Stufe für N.C.", () => {
    const items = seq(["C", 4], ["nc", 4], ["C", 4]);
    expect(symbolStrip(items).length).toBe(1);
    expect(leadsheetLabels(items, C).map((l) => l.roman)).toEqual(["I", "", "I"]);
  });
});

describe("Reharmonisierung: N.C. bleibt N.C.", () => {
  const ch = (r: string, q: "maj" | "m" | "7" = "maj"): Chord => makeChord(r, q);
  it("ohne N.C. genau reharmonize", () => {
    const input = { chords: [ch("D", "m"), ch("G", "7"), ch("C")], beats: [4, 4, 4], next: null };
    expect(reharmonizeSlots(input, C)).toEqual(reharmonize(input, C));
  });
  it("Regeln je Stück zwischen den N.C.; N.C. an ihrem Platz mit Länge", () => {
    const chords = [ch("G", "7"), null, ch("D", "m"), ch("G", "7"), ch("C")];
    const beats = [4, 4, 4, 4, 4];
    const out = reharmonizeSlots({ chords, beats, next: null }, C);
    expect(out.length).toBeGreaterThan(0);
    for (const v of out) {
      expect(v.chords.length).toBe(v.beats.length);
      const k = v.chords.indexOf(null);
      expect(k).toBeGreaterThan(-1);
      expect(v.chords.filter((c) => c === null).length).toBe(1);
      const before = v.beats.slice(0, k).reduce((s, b) => s + b, 0);
      expect([before, v.beats[k]]).toEqual([4, 4]);
      expect(v.beats.reduce((s, b) => s + b, 0)).toBe(20);
    }
    // vor einem N.C. kein Auflösungsziel: der Tritonus-Ersatz greift nur im zweiten Stück (G7 → C)
    const tri = out.find((v) => v.rule === "tritoneSub");
    expect(tri?.chords[0]).toEqual(ch("G", "7"));
  });
});
