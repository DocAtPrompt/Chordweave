import { describe, expect, it } from "vitest";
import { DIAGRAM, DIAGRAM_FRETS, gripDiagram } from "./diagram";
import { parseGripId } from "./grip";
import { GUITAR, UKULELE } from "./instruments";

const g = (id: string, inst = GUITAR) => parseGripId(id, inst)!;
const { stringGap, fretGap, side, top } = DIAGRAM;

describe("gripDiagram", () => {
  it("C x32010: Sattel, × auf der tiefen E-Saite, ○ auf G und hoher E, Punkte mit Fingern", () => {
    const d = gripDiagram(g("x32010"));
    expect(d.nut).toBe(true);
    expect(d.strings).toEqual([0, 1, 2, 3, 4, 5].map((s) => side + s * stringGap));
    expect(d.frets).toHaveLength(DIAGRAM_FRETS + 1);
    expect(d.markers.map((m) => [m.x, m.kind])).toEqual([[d.strings[0], "mute"], [d.strings[3], "open"], [d.strings[5], "open"]]);
    // A-Saite 3. Bund (Finger 3), D-Saite 2. Bund (Finger 2), H-Saite 1. Bund (Finger 1)
    expect(d.dots).toEqual([
      { x: d.strings[1], y: top + 2.5 * fretGap, finger: 3 },
      { x: d.strings[2], y: top + 1.5 * fretGap, finger: 2 },
      { x: d.strings[4], y: top + 0.5 * fretGap, finger: 1 },
    ]);
    expect(d.barre).toBe(null);
  });

  it("F 133211: Barré über alle Saiten im 1. Bund, übrige Punkte einzeln", () => {
    const d = gripDiagram(g("133211"));
    expect(d.barre).toEqual({ x1: d.strings[0], x2: d.strings[5], y: top + 0.5 * fretGap, finger: 1 });
    expect(d.dots.map((x) => x.finger)).toEqual([3, 4, 2]);
    expect(d.markers).toEqual([]);
  });

  it("höhere Lage: kein Sattel, Bundangabe ab dem tiefsten gegriffenen Bund", () => {
    const d = gripDiagram(g("x-10-12-12-11-x"));
    expect(d.nut).toBe(false);
    expect(d.baseFret).toBe(10);
    expect(d.dots[0].y).toBe(top + 0.5 * fretGap);
  });

  it("Linkshänder spiegelt nur die Darstellung", () => {
    const right = gripDiagram(g("x32010"));
    const left = gripDiagram(g("x32010"), true);
    expect(left.strings).toEqual([...right.strings].reverse());
    expect(left.dots.map((d) => d.y)).toEqual(right.dots.map((d) => d.y));
    expect(left.dots.map((d) => left.right + left.left - d.x)).toEqual(right.dots.map((d) => d.x));
    const fb = gripDiagram(g("133211"), true);
    expect(fb.barre!.x1).toBeLessThan(fb.barre!.x2);
  });

  it("Ukulele: vier Saiten, schmaler", () => {
    const d = gripDiagram(g("0003", UKULELE));
    expect(d.strings).toHaveLength(4);
    expect(d.width).toBeLessThan(gripDiagram(g("x32010")).width);
    expect(d.markers.filter((m) => m.kind === "open")).toHaveLength(3);
  });
});
