import { describe, expect, it } from "vitest";
import {
  DEFAULT_METER, METERS, barBeats, countUnit, defaultGroups, groupingsFor, groupsOf, isValidMeter, meterLabel, metersEqual,
  normalizeMeter, pulses, snapBeats, splitBar, strongPulse, type Meter,
} from ".";

const m = (num: number, den: 4 | 8, groups?: number[]): Meter => (groups ? { num, den, groups } : { num, den });

describe("Taktarten", () => {
  it("erlaubte Taktarten: 2/4–7/4 und 5/8, 6/8, 7/8, 9/8, 12/8", () => {
    expect(METERS.map((x) => `${x.num}/${x.den}`)).toEqual(["2/4", "3/4", "4/4", "5/4", "6/4", "7/4", "5/8", "6/8", "7/8", "9/8", "12/8"]);
    expect(DEFAULT_METER).toEqual({ num: 4, den: 4 });
  });

  it("isValidMeter prüft Zähler und Nenner (Gruppierung wird normalisiert, nicht geprüft)", () => {
    for (const x of METERS) expect(isValidMeter(x)).toBe(true);
    expect(isValidMeter(m(8, 4))).toBe(false);
    expect(isValidMeter(m(1, 4))).toBe(false);
    expect(isValidMeter(m(4, 8))).toBe(false);
    expect(isValidMeter(m(3, 8))).toBe(false);
    expect(isValidMeter({ num: 4, den: 2 } as never)).toBe(false);
    expect(isValidMeter({ num: 4.5, den: 4 })).toBe(false);
    expect(isValidMeter(m(7, 8, [9]))).toBe(true);
  });

  it("Vorgaben und wählbare Gruppierungen", () => {
    expect(defaultGroups(m(6, 8))).toEqual([3, 3]);
    expect(defaultGroups(m(9, 8))).toEqual([3, 3, 3]);
    expect(defaultGroups(m(12, 8))).toEqual([3, 3, 3, 3]);
    expect(defaultGroups(m(5, 8))).toEqual([3, 2]);
    expect(defaultGroups(m(7, 8))).toEqual([2, 2, 3]);
    expect(defaultGroups(m(3, 4))).toBeNull();
    expect(groupingsFor(m(5, 8))).toEqual([[3, 2], [2, 3]]);
    expect(groupingsFor(m(7, 8))).toEqual([[2, 2, 3], [2, 3, 2], [3, 2, 2]]);
    expect(groupingsFor(m(6, 8))).toEqual([[3, 3]]);
    expect(groupingsFor(m(4, 4))).toEqual([]);
  });

  it("normalizeMeter: Vorgabe-Gruppierung entfällt, ungültige → Vorgabe, feste Gruppierung bei 6/8, 9/8, 12/8, x/4 ohne", () => {
    expect(normalizeMeter(m(7, 8, [2, 2, 3]))).toEqual({ num: 7, den: 8 });
    expect(normalizeMeter(m(7, 8, [3, 2, 2]))).toEqual({ num: 7, den: 8, groups: [3, 2, 2] });
    expect(normalizeMeter(m(7, 8, [4, 3]))).toEqual({ num: 7, den: 8 });
    expect(normalizeMeter(m(5, 8, [2, 3]))).toEqual({ num: 5, den: 8, groups: [2, 3] });
    expect(normalizeMeter(m(6, 8, [2, 2, 2]))).toEqual({ num: 6, den: 8 });
    expect(normalizeMeter(m(12, 8, [3, 3, 3, 3]))).toEqual({ num: 12, den: 8 });
    expect(normalizeMeter(m(3, 4, [3]))).toEqual({ num: 3, den: 4 });
    expect(normalizeMeter({ num: 9, den: 4 })).toEqual(DEFAULT_METER);
    // neue Objekte, Eingabe unverändert
    const g = [3, 2, 2];
    const n = normalizeMeter(m(7, 8, g));
    expect(n.groups).not.toBe(g);
  });

  it("metersEqual vergleicht die wirksame Gruppierung", () => {
    expect(metersEqual(m(7, 8), m(7, 8, [2, 2, 3]))).toBe(true);
    expect(metersEqual(m(7, 8), m(7, 8, [3, 2, 2]))).toBe(false);
    expect(metersEqual(m(6, 8), m(3, 4))).toBe(false);
    expect(metersEqual(m(6, 8, [2, 2, 2]), m(6, 8))).toBe(true);
    expect(metersEqual(m(4, 4), m(4, 4))).toBe(true);
    expect(groupsOf(m(7, 8, [3, 2, 2]))).toEqual([3, 2, 2]);
    expect(groupsOf(m(7, 8, [9]))).toEqual([2, 2, 3]);
    expect(groupsOf(m(3, 4))).toBeNull();
  });

  it("Taktlänge und Zählzeit-Einheit in Vierteln", () => {
    expect(METERS.map(barBeats)).toEqual([2, 3, 4, 5, 6, 7, 2.5, 3, 3.5, 4.5, 6]);
    expect(countUnit(m(3, 4))).toBe(1);
    expect(countUnit(m(7, 8))).toBe(0.5);
  });

  it("Zählzeiten: x/4 jede Viertel, 6/8 9/8 12/8 punktierte Viertel, 5/8 7/8 Gruppenanfänge", () => {
    expect(pulses(m(3, 4))).toEqual([0, 1, 2]);
    expect(pulses(m(4, 4))).toEqual([0, 1, 2, 3]);
    expect(pulses(m(6, 8))).toEqual([0, 1.5]);
    expect(pulses(m(9, 8))).toEqual([0, 1.5, 3]);
    expect(pulses(m(12, 8))).toEqual([0, 1.5, 3, 4.5]);
    expect(pulses(m(5, 8))).toEqual([0, 1.5]);
    expect(pulses(m(5, 8, [2, 3]))).toEqual([0, 1]);
    expect(pulses(m(7, 8))).toEqual([0, 1, 2]);
    expect(pulses(m(7, 8, [3, 2, 2]))).toEqual([0, 1.5, 2.5]);
  });

  it("strongPulse: schwere Zählzeit zusammengesetzter Taktarten an der Teilung von splitBar, einfache und dreiteilige ohne", () => {
    // 4/4 Zählzeit 3, 6/4 Zählzeit 4, 6/8 zweite Gruppe, 12/8 dritte Gruppe (Taktmitte)
    expect(strongPulse(m(4, 4))).toBe(2);
    expect(strongPulse(m(6, 4))).toBe(3);
    expect(strongPulse(m(6, 8))).toBe(1.5);
    expect(strongPulse(m(12, 8))).toBe(3);
    // einfache Taktarten (2/4, 3/4) und dreiteilige (9/8 = 3 × punktierte Viertel) ohne schwere Zählzeit
    expect(strongPulse(m(2, 4))).toBeNull();
    expect(strongPulse(m(3, 4))).toBeNull();
    expect(strongPulse(m(9, 8))).toBeNull();
    // ungerade: die Zählzeit, an der splitBar teilt (5/4 = 3 + 2, 7/4 = 4 + 3, 5/8 und 7/8 nach Gruppierung)
    expect(strongPulse(m(5, 4))).toBe(3);
    expect(strongPulse(m(7, 4))).toBe(4);
    expect(strongPulse(m(5, 8))).toBe(1.5);
    expect(strongPulse(m(5, 8, [2, 3]))).toBe(1);
    expect(strongPulse(m(7, 8))).toBe(2);
    expect(strongPulse(m(7, 8, [3, 2, 2]))).toBe(1.5);
    for (const x of METERS) {
      const s = strongPulse(x);
      if (s !== null) expect(pulses(x).slice(1)).toContain(s);
    }
  });

  it("splitBar: ganzer bzw. halber Takt nach Zählzeiten (erste Hälfte aufgerundet)", () => {
    expect(splitBar(m(4, 4), 1)).toEqual([4]);
    expect(splitBar(m(7, 8), 1)).toEqual([3.5]);
    expect(splitBar(m(4, 4), 2)).toEqual([2, 2]);
    expect(splitBar(m(6, 8), 2)).toEqual([1.5, 1.5]);
    expect(splitBar(m(3, 4), 2)).toEqual([2, 1]);
    expect(splitBar(m(7, 8), 2)).toEqual([2, 1.5]);
    expect(splitBar(m(5, 8), 2)).toEqual([1.5, 1]);
    expect(splitBar(m(5, 8, [2, 3]), 2)).toEqual([1, 1.5]);
    expect(splitBar(m(7, 8, [3, 2, 2]), 2)).toEqual([1.5, 2]);
    expect(splitBar(m(5, 4), 2)).toEqual([3, 2]);
    expect(splitBar(m(9, 8), 2)).toEqual([3, 1.5]);
    expect(splitBar(m(12, 8), 2)).toEqual([3, 3]);
    expect(splitBar(m(2, 4), 2)).toEqual([1, 1]);
    for (const x of METERS) {
      const [a, b] = splitBar(x, 2);
      expect(a + b).toBe(barBeats(x));
      expect(pulses(x)).toContain(a);
    }
  });

  it("snapBeats rastet auf die Zählzeit-Einheit, mindestens eine Einheit", () => {
    expect(snapBeats(2.4, m(4, 4))).toBe(2);
    expect(snapBeats(2.6, m(3, 4))).toBe(3);
    expect(snapBeats(2.6, m(7, 8))).toBe(2.5);
    expect(snapBeats(2.8, m(6, 8))).toBe(3);
    expect(snapBeats(0.1, m(4, 4))).toBe(1);
    expect(snapBeats(0.1, m(6, 8))).toBe(0.5);
    expect(snapBeats(-3, m(6, 8))).toBe(0.5);
    expect(snapBeats(Number.NaN, m(4, 4))).toBe(1);
  });

  it("meterLabel: strukturiert, Gruppierung nur bei wählbarer Gruppierung", () => {
    expect(meterLabel(m(3, 4))).toEqual({ num: 3, den: 4, groups: null });
    expect(meterLabel(m(6, 8))).toEqual({ num: 6, den: 8, groups: null });
    expect(meterLabel(m(7, 8))).toEqual({ num: 7, den: 8, groups: [2, 2, 3] });
    expect(meterLabel(m(5, 8, [2, 3]))).toEqual({ num: 5, den: 8, groups: [2, 3] });
  });
});

describe("Wächter: src/meter ist rein", () => {
  const sources = import.meta.glob<string>(["/src/meter/*.ts", "!/src/meter/*.test.ts"], { query: "?raw", import: "default", eager: true });
  it("importiert nichts außerhalb von src/meter", () => {
    const bad: string[] = [];
    for (const [file, code] of Object.entries(sources)) {
      for (const mm of code.matchAll(/from\s*["']([^"']+)["']/g)) if (!mm[1].startsWith("./")) bad.push(`${file}: ${mm[1]}`);
    }
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
});
