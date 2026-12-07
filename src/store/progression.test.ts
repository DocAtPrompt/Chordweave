import { describe, expect, it } from "vitest";
import { makeChord, voiceChord, voiceLead, type Quality } from "../theory";
import {
  itemsInRange,
  MAX_BEATS, assignPattern, clampBeats, insertItem, insertItems, itemAt, moveItem, rangeBetween, referenceOf, replaceItems, unassignPattern, removeItem, resizeItem, revoiceAll, sameItems, startBeats, totalBeats, updateChord,
  voiceSequence,
  type TimelineItem,
} from "./progression";

const C = makeChord("C", "maj");
const F = makeChord("F", "maj");
const G = makeChord("G", "maj");

function build(): TimelineItem[] {
  let items: TimelineItem[] = [];
  items = insertItem(items, 0, C, 4);
  items = insertItem(items, 1, F, 4);
  items = insertItem(items, 2, G, 2);
  return items;
}
const roots = (items: TimelineItem[]) => items.map((i) => i.chord!.root);

describe("progression", () => {
  it("fügt an Position ein und begrenzt den Index", () => {
    const items = insertItem(build(), 99, makeChord("A", "m"), 4);
    expect(roots(items)).toEqual(["C", "F", "G", "A"]);
    expect(roots(insertItem(build(), -3, makeChord("A", "m"), 4))).toEqual(["A", "C", "F", "G"]);
  });
  it("vergibt eindeutige IDs", () => {
    const ids = build().map((i) => i.id);
    expect(new Set(ids).size).toBe(3);
  });
  it("verschiebt Elemente", () => {
    const items = build();
    expect(roots(moveItem(items, items[0].id, 3))).toEqual(["F", "G", "C"]);
    expect(roots(moveItem(items, items[2].id, 0))).toEqual(["G", "C", "F"]);
    expect(roots(moveItem(items, items[0].id, 2))).toEqual(["F", "C", "G"]);
  });
  it("entfernt, ändert Länge und Akkord", () => {
    const items = build();
    expect(roots(removeItem(items, items[1].id))).toEqual(["C", "G"]);
    expect(resizeItem(items, items[0].id, 0.2)[0].beats).toBe(0.5);
    expect(resizeItem(items, items[0].id, 6.4)[0].beats).toBe(6.5);
    expect(updateChord(items, items[0].id, F)[0].chord!.root).toBe("F");
  });
  it("gibt beim Ändern der Länge ohne Änderung dasselbe Array zurück", () => {
    const items = build();
    expect(resizeItem(items, items[0].id, 4.2)).toBe(items);
    expect(resizeItem(items, "unbekannt", 3)).toBe(items);
    expect(resizeItem(items, items[0].id, 5)).not.toBe(items);
  });
  it("vergleicht Zeitleisten inhaltlich", () => {
    const items = build();
    expect(sameItems(items, [...items])).toBe(true);
    expect(sameItems(items, moveItem(items, items[1].id, 1))).toBe(true);
    expect(sameItems(items, updateChord(items, items[0].id, { ...C }))).toBe(true);
    expect(sameItems(items, updateChord(items, items[0].id, F))).toBe(false);
    expect(sameItems(items, moveItem(items, items[0].id, 3))).toBe(false);
    expect(sameItems(items, removeItem(items, items[0].id))).toBe(false);
  });
  it("berechnet Startzeiten und Gesamtlänge", () => {
    const items = build();
    expect(startBeats(items)).toEqual([0, 4, 8]);
    expect(totalBeats(items)).toBe(10);
  });
  it("führt alle Stimmen neu", () => {
    const items = revoiceAll(build());
    expect(voiceChord(items[1].chord!)).toEqual([60, 65, 69]);
  });
});

describe("Pattern-Zuweisung", () => {
  it("weist zu, entfernt und erkennt Unterschiede", () => {
    const items = build();
    const withP = assignPattern(items, items[1].id, "p1");
    expect(withP[1].patternId).toBe("p1");
    expect(assignPattern(withP, items[1].id, "p1")).toBe(withP);
    expect(sameItems(items, withP)).toBe(false);
    const without = assignPattern(withP, items[1].id, undefined);
    expect("patternId" in without[1]).toBe(false);
    expect(sameItems(items, without)).toBe(true);
  });
  it("löst Verweise auf gelöschte Patterns", () => {
    let items = build();
    items = assignPattern(items, items[0].id, "p1");
    items = assignPattern(items, items[2].id, "p1");
    expect(unassignPattern(items, "p1").some((i) => i.patternId)).toBe(false);
    expect(unassignPattern(items, "px")).toBe(items);
  });
});

describe("insertItems", () => {
  it("fügt mehrere Akkorde mit Längen ein", () => {
    const base = insertItem([], 0, makeChord("C", "maj"), 4);
    const out = insertItems(base, 0, [makeChord("D", "m"), makeChord("G", "7")], [2, 2]);
    expect(out.map((i) => `${i.chord!.root}:${i.beats}`)).toEqual(["D:2", "G:2", "C:4"]);
    expect(new Set(out.map((i) => i.id)).size).toBe(3);
  });
});

describe("referenceOf", () => {
  const items = [makeChord("C", "maj"), makeChord("F", "maj"), makeChord("G", "maj")].reduce(
    (acc, c) => insertItem(acc, acc.length, c, 4),
    [] as ReturnType<typeof insertItem>,
  );
  const root = (r: ReturnType<typeof referenceOf>) => [r.index, r.ref?.root ?? null, r.prev?.root ?? null];
  it("nimmt die Auswahl, sonst den Anker, sonst den letzten Akkord", () => {
    expect(root(referenceOf(items, items[1].id, items[0].id))).toEqual([1, "F", "C"]);
    expect(root(referenceOf(items, null, items[1].id))).toEqual([1, "F", "C"]);
    expect(root(referenceOf(items, null, null))).toEqual([2, "G", "F"]);
    expect(root(referenceOf(items, items[0].id, null))).toEqual([0, "C", null]);
  });
  it("übergeht veraltete IDs und liefert bei leerer Timeline keinen Bezug", () => {
    expect(root(referenceOf(items, "weg", "auch-weg"))).toEqual([2, "G", "F"]);
    expect(referenceOf([], null, null)).toEqual({ index: -1, ref: null, prev: null });
  });
});

describe("voiceSequence", () => {
  const high = makeChord("C", "maj", { octave: 6 });
  const low = makeChord("F", "maj", { octave: 2 });
  it("führt ohne Startakkord ab dem ersten Akkord", () => {
    const out = voiceSequence(null, [high, low]);
    expect(out[0]).toEqual(high);
    expect(out[1]).toEqual(voiceLead(voiceChord(high), low));
  });
  it("führt mit Startakkord schon den ersten Akkord", () => {
    const out = voiceSequence(C, [high, low]);
    expect(out[0]).toEqual(voiceLead(voiceChord(C), high));
    expect(out[1]).toEqual(voiceLead(voiceChord(out[0]), low));
  });
  it("stimmt mit revoiceAll überein", () => {
    const items = build();
    expect(voiceSequence(null, items.map((i) => i.chord!))).toEqual(revoiceAll(items).map((i) => i.chord!));
  });
});

describe("replaceItems und rangeBetween", () => {
  const items = [makeChord("C", "maj"), makeChord("F", "maj"), makeChord("G", "maj")].reduce(
    (acc, c) => insertItem(acc, acc.length, c, 4),
    [] as TimelineItem[],
  );
  it("ersetzt einen Bereich", () => {
    const out = replaceItems(items, 1, 2, [makeChord("D", "m"), makeChord("G", "7"), makeChord("C", "maj")], [2, 2, 4]);
    expect(out.map((i) => `${i.chord!.root}${i.chord!.quality}:${i.beats}`)).toEqual(["Cmaj:4", "Dm:2", "G7:2", "Cmaj:4"]);
    expect(out[0].id).toBe(items[0].id);
    expect(replaceItems(items, 0, 1, [], [])).toHaveLength(1);
  });
  const bySpec = (spec: [string, Quality, number, string?][]) =>
    spec.reduce((acc, [root, q, beats, pid]) => {
      const out = insertItem(acc, acc.length, makeChord(root, q), beats);
      return pid ? assignPattern(out, out[out.length - 1].id, pid) : out;
    }, [] as TimelineItem[]);
  const pids = (list: TimelineItem[]) => list.map((i) => i.patternId ?? "-");
  it("übernimmt eigene Patterns nach Startzeit, eingeschobene Akkorde bekommen keins", () => {
    const src = bySpec([["D", "m7", 4, "p"], ["G", "7", 4], ["C", "maj7", 4, "q"]]);
    const roots = ["Eb", "Ab", "B", "E", "G", "C"];
    const qs: Quality[] = ["7", "maj7", "7", "maj7", "7", "maj7"];
    const out = replaceItems(src, 0, 2, roots.map((r, i) => makeChord(r, qs[i])), [2, 2, 2, 2, 2, 2]);
    expect(pids(out)).toEqual(["p", "-", "-", "-", "q", "-"]);
  });
  it("übernimmt Patterns bei gleichen Startzeiten eins zu eins", () => {
    const src = bySpec([["C", "maj", 4, "p"], ["F", "maj", 2], ["G", "maj", 2, "q"]]);
    const out = replaceItems(src, 0, 2, [makeChord("A", "m"), makeChord("D", "m"), makeChord("G", "7")], [4, 2, 2]);
    expect(pids(out)).toEqual(["p", "-", "q"]);
  });
  it("misst Startzeiten relativ zum Bereichsanfang", () => {
    const src = bySpec([["C", "maj", 4, "x"], ["D", "m", 4, "p"], ["G", "7", 4, "q"], ["C", "maj", 4, "y"]]);
    const out = replaceItems(src, 1, 2, [makeChord("A", "m"), makeChord("D", "7"), makeChord("G", "7")], [2, 2, 4]);
    expect(pids(out)).toEqual(["x", "p", "-", "q", "y"]);
  });
  it("ohne eigene Patterns bleibt alles beim Standard", () => {
    const out = replaceItems(items, 0, 2, [makeChord("A", "m"), makeChord("D", "m")], [6, 6]);
    expect(out.every((i) => !("patternId" in i))).toBe(true);
  });
  it("bestimmt den Bereich zwischen zwei IDs", () => {
    expect(rangeBetween(items, items[2].id, items[0].id)).toEqual({ from: 0, to: 2 });
    expect(rangeBetween(items, items[1].id, items[1].id)).toEqual({ from: 1, to: 1 });
    expect(rangeBetween(items, "weg", items[1].id)).toEqual({ from: 1, to: 1 });
    expect(rangeBetween(items, null, null)).toBeNull();
  });
});

describe("itemAt", () => {
  it("findet den klingenden Akkord", () => {
    const items = insertItems([], 0, [C, F, G], [4, 2, 2]);
    expect(itemAt(items, 0)?.chord!.root).toBe("C");
    expect(itemAt(items, 3.99)?.chord!.root).toBe("C");
    expect(itemAt(items, 4)?.chord!.root).toBe("F");
    expect(itemAt(items, 7.5)?.chord!.root).toBe("G");
    expect(itemAt(items, 8)).toBeNull();
    expect(itemAt([], 0)).toBeNull();
  });
});

describe("Längen-Grenze (MAX_BEATS)", () => {
  it("klemmt Längen auf ½ bis 64 Schläge in ½-Schritten", () => {
    expect(MAX_BEATS).toBe(64);
    expect([0, 0.4, 3.6, 64, 65, 1000, Number.NaN].map(clampBeats)).toEqual([0.5, 0.5, 3.5, 64, 64, 64, 1]);
  });
  it("resizeItem, insertItem, insertItems und replaceItems halten die Grenze ein", () => {
    const items = build();
    expect(resizeItem(items, items[0].id, 200)[0].beats).toBe(64);
    expect(insertItem([], 0, C, 99)[0].beats).toBe(64);
    expect(insertItems([], 0, [C, F], [70, 0]).map((i) => i.beats)).toEqual([64, 0.5]);
    expect(replaceItems(items, 0, 0, [C], [128])[0].beats).toBe(64);
  });
});

describe("itemsInRange", () => {
  const its = [4, 2, 2, 4].map((beats, i) => ({ id: `r${i}`, chord: makeChord("C", "maj"), beats }));
  it("ganzer Bereich: dieselben Einträge", () => {
    const r = itemsInRange(its, 0, 12);
    expect(r).toHaveLength(4);
    r.forEach((x, i) => expect(x).toBe(its[i]));
  });
  it("Bereich auf Akkordgrenzen", () => {
    expect(itemsInRange(its, 4, 8).map((x) => [x.id, x.beats])).toEqual([["r1", 2], ["r2", 2]]);
  });
  it("angeschnittene Akkorde werden gekürzt", () => {
    expect(itemsInRange(its, 2, 10).map((x) => [x.id, x.beats])).toEqual([["r0", 2], ["r1", 2], ["r2", 2], ["r3", 2]]);
  });
  it("leerer Bereich", () => {
    expect(itemsInRange(its, 5, 5)).toEqual([]);
    expect(itemsInRange(its, 20, 30)).toEqual([]);
  });
});
