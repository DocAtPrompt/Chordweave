import { describe, expect, it } from "vitest";
import { METERS, barBeats, groupingsFor, normalizeMeter, type Meter } from "./meter";
import { barShares } from "./shares";

describe("barShares: Längen aus 4/4 als Taktanteile", () => {
  it("4/4 bleibt unverändert", () => {
    expect(barShares([4, 2, 2, 8, 4], { num: 4, den: 4 })).toEqual([4, 2, 2, 8, 4]);
  });
  it("ganzer Takt → ganzer Takt, halber Takt → Hälfte nach Zählzeiten", () => {
    expect(barShares([4, 2, 2], { num: 6, den: 8 })).toEqual([3, 1.5, 1.5]);
    expect(barShares([2, 2, 4], { num: 3, den: 4 })).toEqual([2, 1, 3]);
    expect(barShares([2, 2], { num: 7, den: 8 })).toEqual([2, 1.5]);
    expect(barShares([2, 2], { num: 5, den: 8 })).toEqual([1.5, 1]);
    expect(barShares([8], { num: 7, den: 8 })).toEqual([7]);
  });
  it("ein halber Takt an der Taktmitte bekommt die zweite Hälfte", () => {
    // 2 + 4 + 2 in 3/4: erste Hälfte, dann über die Taktmitte (zweite + erste Hälfte), dann zweite Hälfte.
    expect(barShares([2, 4, 2], { num: 3, den: 4 })).toEqual([2, 3, 1]);
  });
  it("Summe = Anzahl Takte × Taktlänge, Längen positiv und in ½", () => {
    for (const m of METERS) {
      const r = barShares([2, 2, 4, 8, 2, 4, 2], m);
      expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(6 * barBeats(m), 9);
      expect(r.every((b) => b > 0 && Number.isInteger(b * 2))).toBe(true);
    }
  });
  it("andere Längen (keine Vielfachen von ½ Takt) werden anteilig umgerechnet, mindestens ½", () => {
    expect(barShares([1, 3], { num: 6, den: 8 })).toEqual([1, 2]);
    expect(barShares([1], { num: 5, den: 8 })).toEqual([0.5]);
  });
  it("Mischlängen: Summe = Takte × Taktlänge ([2, 1, 1] in 3/4 ist ein Takt)", () => {
    expect(barShares([2, 1, 1], { num: 3, den: 4 })).toEqual([2, 0.5, 0.5]);
    expect(barShares([2, 1, 1, 4], { num: 6, den: 8 }).reduce((a, b) => a + b, 0)).toBe(6);
    expect(barShares([1, 1, 2], { num: 7, den: 8 }).reduce((a, b) => a + b, 0)).toBe(3.5);
  });
  it("Fuzz über alle Taktarten und Gruppierungen: Taktanfänge bleiben Taktanfänge, Summe passt, Längen ≥ ½ in ½", () => {
    const all: Meter[] = METERS.flatMap((m) =>
      groupingsFor(m).length > 1 ? groupingsFor(m).map((groups) => normalizeMeter({ ...m, groups })) : [m],
    );
    let seed = 7;
    const rnd = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 16) % n;
    };
    for (let run = 0; run < 400; run++) {
      const beats = Array.from({ length: 1 + rnd(8) }, () => 1 + rnd(8));
      const total = beats.reduce((a, b) => a + b, 0);
      for (const m of all) {
        const out = barShares(beats, m);
        const label = `${beats} @ ${m.num}/${m.den}${m.groups ? ` (${m.groups})` : ""}: ${out}`;
        expect(out.every((x) => x >= 0.5 && Number.isInteger(x * 2)), label).toBe(true);
        if (total % 4 === 0) expect(out.reduce((a, b) => a + b, 0), label).toBe((total / 4) * barBeats(m));
        let p4 = 0;
        let p = 0;
        beats.forEach((b, i) => {
          if (p4 % 4 === 0) expect(p, `${label} – Akkord ${i}`).toBe((p4 / 4) * barBeats(m));
          p4 += b;
          p += out[i];
        });
      }
    }
  });
});
