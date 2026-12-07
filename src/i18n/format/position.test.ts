import { describe, expect, it } from "vitest";
import { barMap } from "../../store/progression";
import { barPosition } from "../../transport/barPosition";

/** Takt-Abbildung einer leeren Folge in bpb/4 (reicht über das Ende in dieser Taktart weiter). */
const barBeat = (position: number, bpb: number) => barPosition(barMap([], { num: bpb > 0 ? bpb : 4, den: 4 }), position);
import { makeFmt } from "../fmt";
import { positionText } from "./position";

const de = (position: number, bpb: number) => positionText(makeFmt("de"), barBeat(position, bpb));

describe("positionText", () => {
  it("Takt und Schlag ab 1", () => {
    expect(de(0, 4)).toBe("Takt 1 · 1");
    expect(de(3.99, 4)).toBe("Takt 1 · 4");
    expect(de(4, 4)).toBe("Takt 2 · 1");
    expect(de(13.5, 4)).toBe("Takt 4 · 2");
  });
  it("andere Taktarten", () => {
    expect(de(7, 3)).toBe("Takt 3 · 2");
  });
  it("negative und ungültige Positionen zählen als Anfang", () => {
    expect(de(-2, 4)).toBe("Takt 1 · 1");
    expect(de(Number.NaN, 4)).toBe("Takt 1 · 1");
    expect(de(5, 0)).toBe("Takt 2 · 2");
  });
  it("beide Sprachen", () => {
    expect(positionText(makeFmt("de"), barBeat(9, 4))).toBe("Takt 3 · 2");
    expect(positionText(makeFmt("en"), barBeat(9, 4))).toBe("Bar 3 · 2");
  });
});
