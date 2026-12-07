import { describe, expect, it } from "vitest";
import { KnobGesture } from "./knobGesture";

describe("KnobGesture", () => {
  it("zeichnet den ersten echten Wechsel einer Drehbewegung auf, auch wenn davor nur gedreht wurde", () => {
    const g = new KnobGesture(500);
    // Die ersten Werte liegen noch im Bereich des aktuellen Patterns (kein Wechsel)
    expect(g.move(0, false)).toBe(false);
    expect(g.move(20, false)).toBe(false);
    expect(g.move(40, true)).toBe(true);
    expect(g.move(60, true)).toBe(false);
    expect(g.move(300, true)).toBe(false);
  });
  it("beginnt nach 500 ms Ruhe eine neue Bewegung", () => {
    const g = new KnobGesture(500);
    expect(g.move(0, true)).toBe(true);
    expect(g.move(400, true)).toBe(false);
    expect(g.move(901, false)).toBe(false);
    expect(g.move(950, true)).toBe(true);
  });
  it("beginnt nach einem fremden Verlaufsschritt (Rückgängig, Wiederholen, andere Änderung) eine neue Bewegung", () => {
    const g = new KnobGesture(500);
    expect(g.move(0, true, 1)).toBe(true);
    g.recorded(2); // eigener Schritt: Verlauf jetzt bei Stand 2
    expect(g.move(50, true, 2)).toBe(false);
    // Rückgängig mitten in der Bewegung (Stand 3): der nächste Wechsel ist wieder ein eigener Schritt
    expect(g.move(100, true, 3)).toBe(true);
    g.recorded(4);
    expect(g.move(150, false, 4)).toBe(false);
    expect(g.move(200, true, 4)).toBe(false);
  });
});
