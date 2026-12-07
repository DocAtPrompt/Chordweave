import { describe, expect, it } from "vitest";
import { Random } from "./random";

describe("Random", () => {
  it("ist mit gleichem Seed reproduzierbar", () => {
    const a = new Random(42);
    const b = new Random(42);
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
    expect(new Random(1).next()).not.toBe(new Random(2).next());
  });
  it("liefert Werte in [0, 1)", () => {
    const r = new Random(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it("wählt gewichtet und ignoriert Gewicht 0", () => {
    const r = new Random(3);
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 2000; i++) counts[r.pick(["a", "b", "c"] as const, (x) => ({ a: 3, b: 1, c: 0 })[x])!]++;
    expect(counts.c).toBe(0);
    expect(counts.a).toBeGreaterThan(counts.b * 2);
    expect(r.pick([], () => 1)).toBeUndefined();
    expect(r.pick(["x"], () => 0)).toBeUndefined();
  });
  it("mischt ohne Elemente zu verlieren", () => {
    expect(new Random(5).shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
  });
});
