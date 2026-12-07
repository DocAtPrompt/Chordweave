import { describe, expect, it } from "vitest";
import { makeChord, voiceChord, type BassSuggestion, type LeadMetrics } from "../theory";
import { toSplit } from "../store/leading";
import { ProjectStore } from "../store/project.svelte";
import type { TimelineItem } from "../store/progression";
import type { Meter } from "../meter";
import {
  VOICE_LEADING_ORDER, bassChoicePatch, beforeThenAfter, bassPreviewId, chordLabel, inversionBassName, metricRows, openSuggestion, showsPin,
  suggestionsByIndex, topOptions,
} from "./voiceDialogs";

const metrics = (movement: number, topLeaps: number, violations: number): LeadMetrics => ({
  changes: 3, movement, topLeaps, violations: Array.from({ length: violations }, (_, i) => ({ kind: "overlap" as const, index: i })),
});
const sugg = (index: number, key: string): BassSuggestion => ({
  index, inversion: 1, before: ["C", "G", "A"], after: ["C", "B", "A"], reason: "passing", key,
});

describe("Kopfleiste", () => {
  it("Reihenfolge: Jazz/Pop, Klassisch, Aus", () => {
    expect(VOICE_LEADING_ORDER).toEqual(["jazzPop", "classical", "off"]);
  });
});

describe("Kennzahlen-Tabelle (Neu führen)", () => {
  it("drei Zeilen, kleiner ist besser, Bewegung auf eine Nachkommastelle verglichen", () => {
    const rows = metricRows({ before: metrics(3.04, 2, 3), after: metrics(2.96, 2, 4) });
    expect(rows.map((r) => r.id)).toEqual(["movement", "topLeaps", "violations"]);
    expect(rows[0]).toMatchObject({ before: 3, after: 3, trend: "same" });
    expect(rows[1].trend).toBe("same");
    expect(rows[2]).toMatchObject({ before: 3, after: 4, trend: "worse" });
    expect(metricRows({ before: metrics(4, 1, 0), after: metrics(2.5, 0, 0) })[0]).toMatchObject({ after: 2.5, trend: "better" });
  });
});

describe("Inspektor", () => {
  it("Spitzenton-Auswahl: erreichbare Töne mit Namen in der Schreibweise des Akkords", () => {
    const ab = topOptions(toSplit(makeChord("Ab", "maj7")), "jazzPop");
    expect(ab.map((o) => o.name)).toEqual(["Ab", "C", "Eb", "G"]);
    expect(ab.map((o) => o.rel)).toEqual([0, 4, 7, 11]);
    // Eng mit Option: Optionen liegen in der Stimmführung immer oben → nur die Option ist wählbar
    expect(topOptions(toSplit(makeChord("C", "7", { extensions: ["9"] })), "jazzPop").map((o) => o.name)).toEqual(["D"]);
  });
  it("Basston je Umkehrung (Titel der Knöpfe)", () => {
    const g7 = makeChord("G", "7");
    expect([0, 1, 2, 3].map((i) => inversionBassName(g7, i))).toEqual(["G", "B", "D", "F"]);
    expect(inversionBassName(makeChord("C", "maj"), 3)).toBe("G");
  });
  it("„festgenagelt · lösen“ bei Festnageln oder Spitzenton-Vorgabe", () => {
    expect(showsPin(makeChord("C", "maj"))).toBe(false);
    expect(showsPin({ ...makeChord("C", "maj"), pinned: true })).toBe(true);
    expect(showsPin({ ...makeChord("C", "maj"), top: 4 })).toBe(true);
  });
  it("Symbol: neue Darstellung mit Bass der Umkehrung als Slash, alte Darstellung ohne", () => {
    const g = makeChord("G", "maj", { inversion: 1 });
    expect(chordLabel(toSplit(g))).toBe("G/B");
    expect(chordLabel(g)).toBe("G");
    expect(chordLabel(toSplit(makeChord("D", "m7", { bass: "G" })))).toBe("Dm7/G");
    // eingespielt (eigene Töne): erkannter Akkord mit Bass
    expect(chordLabel({ ...toSplit(makeChord("C", "maj")), customNotes: [52, 55, 60] })).toBe("C/E");
  });
});

describe("Rufzeichen und Fenster", () => {
  it("Vorschlag je Index; das Fenster gilt nur, solange derselbe Vorschlag (Index und Schlüssel) besteht", () => {
    const list = [sugg(1, "k1"), sugg(3, "k3")];
    expect([...suggestionsByIndex(list).keys()]).toEqual([1, 3]);
    expect(openSuggestion(list, { index: 3, key: "k3" })).toBe(list[1]);
    expect(openSuggestion(list, { index: 3, key: "anders" })).toBeNull();
    expect(openSuggestion([sugg(1, "k1")], { index: 3, key: "k3" })).toBeNull();
    expect(openSuggestion(list, null)).toBeNull();
    expect(bassPreviewId(list[0])).not.toBe(bassPreviewId(list[1]));
  });
  it("Anhören: erst bisher, dann mit Vorschlag; die zweite Hälfte beginnt einen Takt, IDs eindeutig", () => {
    const item = (id: string, root: string, inversion = 0): TimelineItem => ({ id, chord: toSplit(makeChord(root, "maj", { inversion })), beats: 3 });
    const meter: Meter = { num: 4, den: 4 };
    const before = { items: [item("a", "C"), item("b", "G"), item("c", "A")], meter };
    const after = { items: [item("a", "C"), item("b", "G", 1), item("c", "A")], meter };
    const r = beforeThenAfter(before, after);
    expect(r.items.map((i) => i.id)).toEqual(["a", "b", "c", "a~2", "b~2", "c~2"]);
    expect(r.items[3].meter).toEqual(meter);
    expect(r.items.slice(0, 3).every((i) => !i.meter)).toBe(true);
    expect(voiceChord(r.items[4].chord!)[0] % 12).toBe(11);
    expect(r.meter).toBe(meter);
  });
  it("Anhören in der Taktlage: Vorlauf nur vor der ersten Hälfte, die zweite schließt direkt an", () => {
    const item = (id: string, root: string | null, beats: number, inversion = 0): TimelineItem =>
      ({ id, chord: root ? toSplit(makeChord(root, "maj", { inversion })) : null, beats });
    const meter: Meter = { num: 4, den: 4 };
    const before = { items: [item("x", null, 2), item("a", "C", 2), item("b", "G", 2), item("c", "A", 2)], meter, start: 2 };
    const after = { items: [item("x", null, 2), item("a", "C", 2), item("b", "G", 2, 1), item("c", "A", 2)], meter, start: 2 };
    const r = beforeThenAfter(before, after);
    expect(r.start).toBe(2);
    expect(r.items.map((i) => i.id)).toEqual(["x", "a", "b", "c", "a~2", "b~2", "c~2"]);
    // zweite Hälfte: direkt nach der ersten, mit einem Taktanfang in der Taktart ihres ersten Elements
    expect(r.items[4].meter).toEqual(meter);
    expect(r.items[4].chord!.root).toBe("C");
  });
});

// Bass-Knopf im Inspektor: ein Bass-Akkordton ersetzt einen Slash-Bass – G/F → „B“ → G/B (Umkehrung, `bass` entfernt;
// eigene Töne entfallen).
describe("Bass-Knopf ersetzt einen Slash-Bass", () => {
  it("bassChoicePatch: Umkehrung, ohne Slash-Bass und eigene Töne", () => {
    expect(bassChoicePatch(1)).toEqual({ inversion: 1, bass: undefined, customNotes: undefined });
  });
  it("im Store: G/F → B → G/B", () => {
    const p = new ProjectStore();
    p.append({ ...makeChord("G", "maj"), bass: "F" });
    p.select(p.items[0].id);
    expect(chordLabel(p.items[0].chord)).toBe("G/F");
    p.setCurrent({ ...p.items[0].chord!, ...bassChoicePatch(1) });
    const c = p.items[0].chord!;
    expect(c.bass).toBeUndefined();
    expect(c.inversion).toBe(1);
    expect(chordLabel(c)).toBe("G/B");
  });
});

