import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import type { Meter } from "../meter";
import {
  barIndexAt, barMap, clampBeats, insertItems, markInsertedChange, meterAt, meterSections, itemMeters, moveItemChanged, normalizeChanges,
  normalizeMeters, removeItem, replaceItems, resizeItem, sameBars, sameItems, sameSound, sameSoundBars, setItemMeter, setMeterAt, type TimelineItem,
} from "./progression";

const M44: Meter = { num: 4, den: 4 };
const M34: Meter = { num: 3, den: 4 };
const M68: Meter = { num: 6, den: 8 };
const M78: Meter = { num: 7, den: 8 };
const M78b: Meter = { num: 7, den: 8, groups: [3, 2, 2] };
const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };

/** Akkorde mit Längen und optionalen Taktartwechseln, z. B. [["C", 4], ["F", 3, M34]]. */
function seq(spec: [string, number, Meter?][]): TimelineItem[] {
  const items = insertItems([], 0, spec.map(([r]) => makeChord(r, "maj")), spec.map(([, b]) => b));
  return items.map((it, i) => (spec[i][2] ? { ...it, meter: spec[i][2] } : it));
}
const meters = (items: TimelineItem[]) => items.map((i) => (i.meter ? `${i.meter.num}/${i.meter.den}${i.meter.groups ? `(${i.meter.groups.join("+")})` : ""}` : null));
const bars = (items: TimelineItem[], start: Meter = M44) =>
  barMap(items, start).map((b) => `${b.start}+${b.length}${b.short ? "!" : ""} ${b.meter.num}/${b.meter.den}`);

describe("clampBeats in ½-Schritten", () => {
  it("½ … 64, auf ½ gerundet, Ungültiges → 1", () => {
    expect([0, 0.2, 0.4, 0.5, 1.3, 3.6, 3.75, 64, 65, 1000, Number.NaN, Infinity, -Infinity].map(clampBeats))
      .toEqual([0.5, 0.5, 0.5, 0.5, 1.5, 3.5, 4, 64, 64, 64, 1, 64, 1]);
  });
  it("resizeItem und insertItems klemmen ebenso", () => {
    const items = seq([["C", 4]]);
    expect(resizeItem(items, items[0].id, 3.4)[0].beats).toBe(3.5);
    expect(insertItems([], 0, [makeChord("C", "maj")], [2.6])[0].beats).toBe(2.5);
  });
});

describe("meterAt / meterSections / itemMeters", () => {
  const items = seq([["C", 4], ["F", 3, M34], ["G", 3], ["A", 3.5, M78]]);
  it("geltende Taktart je Index", () => {
    expect([0, 1, 2, 3].map((i) => meterAt(items, M44, i))).toEqual([M44, M34, M34, M78]);
    expect(meterAt(items, M44, -1)).toBe(M44);
    expect(meterAt(items, M44, 99)).toEqual(M78);
    expect(meterAt([], M68, 0)).toBe(M68);
    expect(itemMeters(items, M44)).toEqual([M44, M34, M34, M78]);
  });
  it("Abschnitte lückenlos, end exklusiv", () => {
    expect(meterSections(items, M44)).toEqual([
      { start: 0, end: 1, meter: M44 },
      { start: 1, end: 3, meter: M34 },
      { start: 3, end: 4, meter: M78 },
    ]);
    expect(meterSections([], M44)).toEqual([]);
  });
});

describe("barMap", () => {
  it("leere Folge: ein Takt der Anfangstaktart", () => {
    expect(barMap([], M68)).toEqual([{ start: 0, length: 3, meter: M68, short: false, pulses: [0, 1.5] }]);
  });
  it("ohne Wechsel: Takte der Anfangstaktart, letzter Takt voll lang", () => {
    expect(bars(seq([["C", 4], ["F", 2]]))).toEqual(["0+4 4/4", "4+4 4/4"]);
    expect(bars(seq([["C", 3], ["F", 3]]), M34)).toEqual(["0+3 3/4", "3+3 3/4"]);
    expect(bars(seq([["C", 1.5], ["F", 1.5], ["G", 1]]), M68)).toEqual(["0+3 6/8", "3+3 6/8"]);
  });
  it("jeder Wechselakkord beginnt einen Takt; der nicht volle Takt davor ist verkürzt", () => {
    expect(bars(seq([["C", 4], ["F", 2], ["G", 3, M34], ["A", 3]]))).toEqual(["0+4 4/4", "4+2! 4/4", "6+3 3/4", "9+3 3/4"]);
    expect(bars(seq([["C", 4], ["G", 3.5, M78], ["A", 1]]))).toEqual(["0+4 4/4", "4+3.5 7/8", "7.5+3.5 7/8"]);
  });
  it("Zählzeiten absolut; im verkürzten Takt nur die enthaltenen", () => {
    const b = barMap(seq([["C", 6, M68], ["F", 2], ["G", 3.5, M78]]), M44);
    expect(b.map((x) => x.pulses)).toEqual([[0, 1.5], [3, 4.5], [6, 7.5], [8, 9, 10]]);
    expect(b[2]).toMatchObject({ start: 6, length: 2, short: true });
  });
  it("Gruppierung bestimmt die Zählzeiten", () => {
    expect(barMap(seq([["C", 3.5]]), M78b)[0].pulses).toEqual([0, 1.5, 2.5]);
  });
  it("Wechsel am ersten Akkord gilt als Anfangstaktart (auch unbereinigt)", () => {
    expect(bars(seq([["C", 3, M34]]))).toEqual(["0+3 3/4"]);
  });
  it("lückenlos und bis zum Ende: Summe der Takte ≥ Länge", () => {
    const items = seq([["C", 0.5], ["F", 2.5, M78], ["G", 7], ["A", 5, M44], ["B", 0.5, M68]]);
    const b = barMap(items, M34);
    for (let i = 1; i < b.length; i++) expect(b[i].start).toBe(b[i - 1].start + b[i - 1].length);
    expect(b[0].start).toBe(0);
    expect(b.at(-1)!.start + b.at(-1)!.length).toBeGreaterThanOrEqual(15.5);
    expect(b.at(-1)!.short).toBe(false);
  });
});

describe("barIndexAt", () => {
  it("Index des Takts, der den Zeitpunkt enthält; davor 0, dahinter der letzte", () => {
    const b = barMap(seq([["C", 4], ["F", 2], ["G", 3, M34], ["A", 3]]), M44);
    expect([0, 3.5, 4, 5.5, 6, 8.9, 9, 11.5, 50, -1].map((x) => barIndexAt(b, x))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3, 0]);
    expect(barIndexAt([], 3)).toBe(0);
  });
});

describe("normalizeMeters", () => {
  it("Regel 1: Wechsel auf die ohnehin geltende Taktart entfällt (inkl. Gruppierung)", () => {
    const r = normalizeMeters(seq([["C", 4], ["F", 4, M44], ["G", 3.5, M78], ["A", 3.5, { num: 7, den: 8, groups: [2, 2, 3] }], ["B", 3.5, M78b]]), M44);
    expect(meters(r.items)).toEqual([null, null, "7/8", null, "7/8(3+2+2)"]);
  });
  it("Regel 1 verfeinert: ein Wechsel auf die geltende Taktart bleibt, wenn der Akkord sonst mitten im Takt läge (Taktanfang hier)", () => {
    // F beginnt bei 2 (mitten im 4/4-Takt): der 4/4-Wechsel bleibt und beginnt einen Takt, der Takt davor ist verkürzt.
    const r = normalizeMeters(seq([["C", 2], ["F", 4, M44], ["G", 4]]), M44);
    expect(meters(r.items)).toEqual([null, "4/4", null]);
    expect(bars(r.items)).toEqual(["0+2! 4/4", "2+4 4/4", "6+4 4/4"]);
    // gleiche Taktart nach einem Abschnitt: am Taktanfang des laufenden Abschnitts entfällt er, sonst bleibt er
    const s = normalizeMeters(seq([["C", 4], ["F", 3, M34], ["G", 3, M34], ["A", 2, M34], ["B", 3, M34]]), M44);
    expect(meters(s.items)).toEqual([null, "3/4", null, null, "3/4"]);
    // idempotent: noch einmal ohne Änderung
    expect(normalizeMeters(s.items, s.startMeter).items).toBe(s.items);
  });
  it("Löschen bzw. Verschieben eines Abschnitts lässt das Taktraster dahinter stehen (A 2, B 3 in 3/4, C 4 in 4/4, D 4)", () => {
    const items = normalizeMeters(seq([["A", 2], ["B", 3, M34], ["C", 4, M44], ["D", 4]]), M44).items;
    const starts = (its: TimelineItem[]) => {
      const b = barMap(its, M44).map((x) => x.start);
      let t = 0;
      return its.map((it) => {
        const on = b.includes(t);
        t += it.beats;
        return `${it.chord!.root}${on ? "|" : ""}`;
      });
    };
    expect(starts(items)).toEqual(["A|", "B|", "C|", "D|"]);
    const removed = normalizeMeters(removeItem(items, items[1].id), M44).items;
    expect(starts(removed)).toEqual(["A|", "C|", "D|"]);
    expect(meters(removed)).toEqual([null, "4/4", null]);
    const moved = moveItemChanged(items, C, M44, items[1].id, 4).items;
    expect(starts(moved)).toEqual(["A|", "C|", "D|", "B|"]);
  });
  it("Regel 2: Wechsel am ersten Akkord wird zur Anfangstaktart", () => {
    const r = normalizeMeters(seq([["C", 3, M34], ["F", 3], ["G", 3, M34]]), M44);
    expect(r.startMeter).toEqual(M34);
    expect(meters(r.items)).toEqual([null, null, null]);
  });
  it("Regel 3: Gruppierung normalisiert (ungültig → Vorgabe, fest bei 6/8, Vorgabe entfällt)", () => {
    const r = normalizeMeters(seq([["C", 4], ["F", 3, { num: 6, den: 8, groups: [2, 2, 2] }], ["G", 3.5, { num: 7, den: 8, groups: [4, 3] }]]), {
      num: 5, den: 8, groups: [3, 2],
    });
    expect(r.startMeter).toEqual({ num: 5, den: 8 });
    expect(meters(r.items)).toEqual([null, "6/8", "7/8"]);
  });
  it("nichts zu tun → dieselben Arrays und Objekte; leere Folge behält die Anfangstaktart", () => {
    const items = seq([["C", 4], ["F", 3, M34]]);
    const r = normalizeMeters(items, M44);
    expect(r.items).toBe(items);
    expect(r.startMeter).toBe(M44);
    expect(normalizeMeters([], M68).startMeter).toBe(M68);
  });
  it("normalizeChanges räumt Tonart und Taktart auf, unabhängig voneinander", () => {
    const items = seq([["C", 4], ["F", 4, M44], ["G", 3, M34]]);
    items[1] = { ...items[1], key: G };
    items[2] = { ...items[2], key: G };
    const r = normalizeChanges(items, C, M44);
    expect(r.items.map((i) => i.key?.tonic ?? null)).toEqual([null, "G", null]);
    expect(meters(r.items)).toEqual([null, null, "3/4"]);
    expect(r.startKey).toBe(C);
    expect(r.startMeter).toBe(M44);
  });
});

describe("setItemMeter / setMeterAt / sameItems / sameSound", () => {
  it("setzt und entfernt den Wechsel (normalisiert); ohne Änderung dasselbe Array", () => {
    const items = seq([["C", 4], ["F", 4]]);
    const a = setItemMeter(items, items[1].id, { num: 7, den: 8, groups: [2, 2, 3] });
    expect(a[1].meter).toEqual(M78);
    expect(setItemMeter(a, a[1].id, M78)).toBe(a);
    expect("meter" in setItemMeter(a, a[1].id, undefined)[1]).toBe(false);
    expect(setItemMeter(items, "fehlt", M34)).toBe(items);
  });
  it("setMeterAt: am ersten Akkord die Anfangstaktart, sonst Wechsel; bereinigt", () => {
    const items = seq([["C", 4], ["F", 4], ["G", 4]]);
    const r0 = setMeterAt(items, M44, 0, M34);
    expect(r0.startMeter).toEqual(M34);
    expect(meters(r0.items)).toEqual([null, null, null]);
    const r1 = setMeterAt(items, M44, 1, M68);
    expect(meters(r1.items)).toEqual([null, "6/8", null]);
    expect(setMeterAt(r1.items, M44, 1, M44).items.every((i) => !i.meter)).toBe(true);
  });
  it("Taktartwechsel ändert den Klang (Pattern-Ausrichtung) – sameSound und sameItems vergleichen ihn", () => {
    const items = seq([["C", 4], ["F", 4]]);
    const changed = setItemMeter(items, items[1].id, M34);
    expect(sameSound(items, changed)).toBe(false);
    expect(sameItems(items, changed)).toBe(false);
    expect(sameSound(changed, setItemMeter(changed, changed[1].id, { num: 3, den: 4 }))).toBe(true);
  });
  it("sameSoundBars: Taktartwechsel zählen nur über die Takt-Abbildung – ein „Taktanfang hier“ auf einem Taktanfang ändert nichts", () => {
    const items = seq([["C", 4], ["F", 4], ["G", 4]]);
    const redundant = setItemMeter(items, items[1].id, M44); // auf Beat 4 = Taktanfang
    const map = (x: TimelineItem[], m: Meter = M44) => barMap(x, m);
    expect(sameSound(items, redundant)).toBe(false);
    expect(sameBars(map(items), map(redundant))).toBe(true);
    expect(sameSoundBars(items, map(items), redundant, map(redundant))).toBe(true);
    // echter Wechsel, Gruppierung, Taktanfang mitten im Takt, andere Anfangstaktart: anderes Raster
    const real = setItemMeter(items, items[1].id, M34);
    expect(sameSoundBars(items, map(items), real, map(real))).toBe(false);
    const g78 = seq([["C", 3.5], ["F", 3.5]]);
    expect(sameSoundBars(g78, map(g78, M78), g78, map(g78, M78b))).toBe(false);
    const mid = seq([["C", 2], ["F", 4], ["G", 4]]);
    const midStart = setItemMeter(mid, mid[1].id, M44);
    expect(sameSoundBars(mid, map(mid), midStart, map(midStart))).toBe(false);
    expect(sameSoundBars(items, map(items), items, map(items, M34))).toBe(false);
    // Klang wie sameSound: Länge, Akkord, Pattern; Tonartwechsel nicht
    expect(sameSoundBars(items, map(items), [{ ...items[0], key: G }, ...items.slice(1)], map(items))).toBe(true);
    const longer = [items[0], items[1], { ...items[2], beats: 8 }];
    expect(sameSoundBars(items, map(items), longer, map(longer))).toBe(false);
    expect(sameSoundBars(items, map(items), [items[0], items[1], { ...items[2], patternId: "p" }], map(items))).toBe(false);
  });
});

describe("Übergabe der Taktartwechsel beim Bearbeiten (wie Tonartwechsel)", () => {
  it("Löschen: der Wechsel geht auf den nächsten Akkord über (sofern ohne eigenen)", () => {
    const items = seq([["C", 4], ["F", 3, M34], ["G", 3], ["A", 3.5, M78]]);
    expect(meters(removeItem(items, items[1].id))).toEqual([null, "3/4", "7/8"]);
    expect(meters(removeItem(items, items[2].id))).toEqual([null, "3/4", "7/8"]);
    const both = seq([["C", 4], ["F", 3, M34], ["A", 3.5, M78]]);
    expect(meters(removeItem(both, both[1].id))).toEqual([null, "7/8"]);
  });
  it("Bereich löschen: der letzte Wechsel im Bereich gilt am Folgeakkord weiter", () => {
    const items = seq([["C", 4], ["F", 3, M34], ["G", 3, M68], ["A", 4]]);
    expect(meters(replaceItems(items, 1, 2, [], []))).toEqual([null, "6/8"]);
  });
  it("Bereich ersetzen: Wechsel nach Startzeit auf den neuen Akkord, der sie enthält", () => {
    const items = seq([["C", 4], ["F", 2, M34], ["G", 3, M68], ["A", 4]]);
    const out = replaceItems(items, 1, 2, [makeChord("D", "m"), makeChord("E", "m")], [3, 2]);
    // Startzeiten alt 0 (3/4), 2 (6/8) → neu: 0–3 enthält beide → der spätere gilt
    expect(meters(out)).toEqual([null, "6/8", null, null]);
  });
  it("Tonart- und Taktartwechsel am selben Akkord gehen beide über", () => {
    const items = seq([["C", 4], ["F", 3, M34], ["A", 4]]);
    items[1] = { ...items[1], key: G };
    const out = removeItem(items, items[1].id);
    expect(out[1]).toMatchObject({ key: G, meter: M34 });
  });
  it("markInsertedChange: Wechsel am ersten eingefügten Akkord, Rückkehr am Folgeakkord", () => {
    const items = seq([["C", 4], ["F", 4], ["G", 4]]);
    const out = markInsertedChange(items, "meter", 1, 1, M34, M44);
    expect(meters(out)).toEqual([null, "3/4", "4/4"]);
  });
});

describe("moveItemChanged: Verschieben deutet weder Tonart noch Taktart um", () => {
  const ids = (items: TimelineItem[]) => items.map((i) => i.chord!.root);
  it("Wechselakkord nach hinten: Quelle wie Löschen, Ziel mit Rückkehr-Wechsel", () => {
    const items = seq([["C", 4], ["F", 3, M34], ["G", 3], ["A", 4, M44], ["B", 4]]);
    const r = moveItemChanged(items, C, M44, items[1].id, 5);
    expect(ids(r.items)).toEqual(["C", "G", "A", "B", "F"]);
    expect(meters(r.items)).toEqual([null, "3/4", "4/4", null, "3/4"]);
  });
  it("an Position 0: wird Anfangstaktart, der bisher erste Akkord wechselt in die alte", () => {
    const items = seq([["C", 4], ["F", 4], ["G", 3, M34]]);
    const r = moveItemChanged(items, C, M44, items[2].id, 0);
    expect(ids(r.items)).toEqual(["G", "C", "F"]);
    expect(r.startMeter).toEqual(M34);
    expect(meters(r.items)).toEqual([null, "4/4", null]);
  });
  it("Akkord ohne Wechsel nimmt die Taktart am Ziel an", () => {
    const items = seq([["C", 4], ["F", 4], ["G", 3, M34], ["A", 3]]);
    const r = moveItemChanged(items, C, M44, items[1].id, 4);
    expect(meters(r.items)).toEqual([null, "3/4", null, null]);
    expect(itemMeters(r.items, r.startMeter).at(-1)).toEqual(M34);
  });
  it("Tonart und Taktart unabhängig: beide wandern mit", () => {
    const items = seq([["C", 4], ["F", 3, M34], ["G", 3], ["A", 4, M44]]);
    items[1] = { ...items[1], key: G };
    items[3] = { ...items[3], key: C };
    const r = moveItemChanged(items, C, M44, items[1].id, 4);
    expect(r.items[3]).toMatchObject({ key: G, meter: M34 });
    expect(r.items[1]).toMatchObject({ key: G, meter: M34 });
    expect(r.items[2]).toMatchObject({ key: C, meter: M44 });
  });
  it("unbekannte ID → unverändert", () => {
    const items = seq([["C", 4]]);
    const r = moveItemChanged(items, C, M44, "x", 0);
    expect(r.items).toBe(items);
  });
});
