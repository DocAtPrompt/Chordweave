import { describe, expect, it } from "vitest";
import { buildGrip, fingering, gripId, gripNotes, parseGripId } from "./grip";
import { GUITAR, UKULELE } from "./instruments";

describe("Instrumente", () => {
  it("Gitarre: Standardstimmung E2–E4, Bünde 0–15", () => {
    expect(GUITAR.strings).toEqual([40, 45, 50, 55, 59, 64]);
    expect(GUITAR.maxFret).toBe(15);
    expect(GUITAR.requireBass).toBe(true);
  });
  it("Ukulele: hohes G (G4 C4 E4 A4), Bünde 0–12, kein Bass-Zwang", () => {
    expect(UKULELE.strings).toEqual([67, 60, 64, 69]);
    expect(UKULELE.maxFret).toBe(12);
    expect(UKULELE.requireBass).toBe(false);
  });
});

describe("gripNotes", () => {
  it("liefert die klingenden Töne tief → hoch, stumme Saiten fehlen", () => {
    expect(gripNotes(parseGripId("x32010", GUITAR)!, GUITAR)).toEqual([48, 52, 55, 60, 64]);
  });
  it("sortiert nach Tonhöhe (Ukulele mit hohem G)", () => {
    expect(gripNotes(parseGripId("0003", UKULELE)!, UKULELE)).toEqual([60, 64, 67, 72]);
  });
  it("tiefster Ton muss nicht auf der tiefsten Saite liegen", () => {
    // E-Saite 7. Bund (B2 = 47), A-Saite leer (A2 = 45)
    expect(gripNotes(buildGrip([7, 0, null, null, null, null])!, GUITAR)).toEqual([45, 47]);
  });
});

describe("gripId / parseGripId", () => {
  it("einstellige Bünde: ein Zeichen je Saite", () => {
    expect(gripId(parseGripId("x32010", GUITAR)!)).toBe("x32010");
    expect(gripId(parseGripId("2010", UKULELE)!)).toBe("2010");
  });
  it("Bünde ≥ 10: Saiten mit Bindestrich getrennt", () => {
    const g = buildGrip([null, 10, 12, 12, 11, null])!;
    expect(gripId(g)).toBe("x-10-12-12-11-x");
    expect(parseGripId("x-10-12-12-11-x", GUITAR)!.frets).toEqual([null, 10, 12, 12, 11, null]);
  });
  it("Rundreise für alle gefundenen Formen", () => {
    for (const id of ["x32010", "133211", "x2323x", "x-12-14-14-14-12", "0003", "10-10-10-12"]) {
      const inst = id.split("-").length === 4 || id.length === 4 ? UKULELE : GUITAR;
      const g = parseGripId(id, inst);
      expect(g, id).not.toBeNull();
      expect(gripId(g!)).toBe(id);
    }
  });
  it("Bindestrich-Form mit einstelligen Bünden wird gelesen, aber kompakt geschrieben", () => {
    expect(gripId(parseGripId("x-3-2-0-1-0", GUITAR)!)).toBe("x32010");
  });
  it("ungültige Texte → null", () => {
    for (const bad of ["", "x3201", "x320100", "x32a10", "x32-010", "x-3-2-0-1-", "16xxxxx", "x-16-x-x-x-x", "05", "x-03-2-0-1-0", "X32010", " x32010"]) {
      expect(parseGripId(bad, GUITAR), bad).toBeNull();
    }
    expect(parseGripId("0003", GUITAR)).toBeNull();
    expect(parseGripId("x32010", UKULELE)).toBeNull();
    expect(parseGripId("x-13-x-x", UKULELE)).toBeNull();
  });
  it("weniger als 3 klingende Saiten → null", () => {
    for (const bad of ["xxxxxx", "xxxx01", "x-x-x-x-1-0"]) expect(parseGripId(bad, GUITAR), bad).toBeNull();
    expect(parseGripId("xx0x", UKULELE)).toBeNull();
    expect(parseGripId("xxx010", GUITAR)).not.toBeNull();
  });
  it("unspielbare Griffe (mehr als 4 Finger) → null", () => {
    expect(parseGripId("x12345", GUITAR)).toBeNull();
  });
});

describe("fingering / buildGrip", () => {
  const fing = (id: string, inst = GUITAR) => parseGripId(id, inst)!;
  it("ohne Barré: Finger nach Bund aufsteigend, dann Saite", () => {
    expect(fing("x32010").fingers).toEqual([null, 3, 2, null, 1, null]);
    expect(fing("x02210").fingers).toEqual([null, null, 2, 3, 1, null]);
    expect(fing("320003").fingers).toEqual([2, 1, null, null, null, 3]);
    expect(fing("x21202").fingers).toEqual([null, 2, 1, 3, null, 4]);
    expect(fing("x32010").barre).toBeUndefined();
  });
  it("Lücke im Bund → ein Finger pro Bund, solange die Finger reichen", () => {
    expect(buildGrip([null, 5, null, 7, null, null])!.fingers).toEqual([null, 1, null, 3, null, null]);
  });
  it("Barré mit Finger 1 im tiefsten Bund, wenn sonst mehr als 4 Finger nötig wären", () => {
    const f = fing("133211");
    expect(f.barre).toEqual({ fret: 1, from: 0, to: 5 });
    expect(f.fingers).toEqual([1, 3, 4, 2, 1, 1]);
    const bm = fing("x24432");
    expect(bm.barre).toEqual({ fret: 2, from: 1, to: 5 });
    expect(bm.fingers).toEqual([null, 1, 3, 4, 2, 1]);
  });
  it("Barré auch bei ≤ 4 Tönen, sobald ≥ 3 im tiefsten Bund liegen", () => {
    const cases: [string, typeof GUITAR, (number | null)[], { fret: number; from: number; to: number }][] = [
      ["2222", UKULELE, [1, 1, 1, 1], { fret: 2, from: 0, to: 3 }],
      ["1114", UKULELE, [1, 1, 1, 4], { fret: 1, from: 0, to: 2 }],
      ["2223", UKULELE, [1, 1, 1, 2], { fret: 2, from: 0, to: 2 }],
      ["3111", UKULELE, [3, 1, 1, 1], { fret: 1, from: 1, to: 3 }],
      ["xx3111", GUITAR, [null, null, 3, 1, 1, 1], { fret: 1, from: 3, to: 5 }],
      ["xx4222", GUITAR, [null, null, 3, 1, 1, 1], { fret: 2, from: 3, to: 5 }],
    ];
    for (const [id, inst, fingers, barre] of cases) {
      const g = fing(id, inst);
      expect(g.fingers, id).toEqual(fingers);
      expect(g.barre, id).toEqual(barre);
    }
  });
  it("kein kleines Barré, wenn eine leere Saite darüber liegt", () => {
    expect(fing("x02220").barre).toBeUndefined();
    expect(fing("x02220").fingers).toEqual([null, null, 1, 2, 3, null]);
    expect(fing("2220", UKULELE).barre).toBeUndefined();
  });
  it("kein Barré über leere oder stumme Saiten, keine leere Saite über dem Barré", () => {
    expect(fingering([1, 3, 3, 2, 1, 0])).toBeNull();
    expect(fingering([1, 3, 0, 2, 1, 1])).toBeNull();
    expect(fingering([1, 3, null, 2, 1, 1])).toBeNull();
  });
  it("baseFret: 1 bis Bund 4, sonst tiefster gegriffener Bund", () => {
    expect(fing("x32010").baseFret).toBe(1);
    expect(fing("x24432").baseFret).toBe(1);
    expect(fing("x35553").baseFret).toBe(3);
    expect(fing("000000").baseFret).toBe(1);
  });
  it("Spannweite > 4 Bünde ist kein Griff", () => {
    expect(buildGrip([null, 1, 5, null, null, null])).toBeNull();
  });
  it("Linkshänder ist reine Darstellung: der Griff hat keine Händigkeit", () => {
    expect(Object.keys(fing("133211")).sort()).toEqual(["barre", "baseFret", "fingers", "frets"]);
  });
});
