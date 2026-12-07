import { describe, expect, it } from "vitest";
import { makeChord, type Chord } from "../theory";
import { playedToSplit, toSplit } from "../store/leading";
import { pinReason } from "./voiceDialogs";

// Grund des Festnagelns im Inspektor: nur, was sich aus den Feldern des Akkords ableiten lässt (kein eigenes Feld in
// der Projektdatei); ist der Grund nicht eindeutig, bewusst „von Hand gesetzt“ statt eines geratenen Grunds.
const split = (c: Chord, extra: Partial<Chord> = {}): Chord => ({ ...toSplit(c), ...extra });

describe("Grund des Festnagelns", () => {
  it("nicht festgenagelt und ohne Spitzenton: kein Grund (Zeile erscheint nicht)", () => {
    expect(pinReason(split(makeChord("C", "maj")), "jazzPop")).toBeNull();
    expect(pinReason(split(makeChord("C", "maj"), { inversion: 1 }), "jazzPop")).toBeNull();
  });

  it("Bass gewählt: Umkehrung bzw. Slash-Bass", () => {
    expect(pinReason(split(makeChord("C", "maj"), { inversion: 1, pinned: true }), "jazzPop")).toBe("bass");
    expect(pinReason(split(makeChord("C", "maj"), { bass: "D", pinned: true }), "classical")).toBe("bass");
  });

  it("Spitzenton gewählt (auch ohne Festnageln, z. B. am Entwurf)", () => {
    expect(pinReason(split(makeChord("C", "maj"), { top: 4, pinned: true }), "jazzPop")).toBe("top");
    expect(pinReason(split(makeChord("C", "maj"), { top: 7 }), "jazzPop")).toBe("top");
  });

  it("eingespielt: gespeicherte Oberstimmen wie gespielt – auch mit Umkehrung aus der Erkennung", () => {
    const played = playedToSplit(makeChord("C", "maj"), [48, 64, 67, 72], "jazzPop");
    expect(played.upper).toBeDefined();
    expect(pinReason(played, "jazzPop")).toBe("played");
    const inverted = playedToSplit(makeChord("C", "maj", { bass: "E" }), [52, 60, 67, 72], "jazzPop");
    expect(inverted.inversion).toBe(1);
    expect(pinReason(inverted, "jazzPop")).toBe("played");
  });

  it("nicht eindeutig: von Hand gesetzt", () => {
    // Bass und Spitzenton gewählt
    expect(pinReason(split(makeChord("C", "maj"), { inversion: 1, top: 7, pinned: true }), "jazzPop")).toBe("manual");
    // Grundstellung festgenagelt: Lage gewählt, Bass zurück auf Grund oder ein im Stil schon geführter Akkord eingespielt
    expect(pinReason(split(makeChord("C", "maj"), { pinned: true }), "jazzPop")).toBe("manual");
    // eingespielt und Spitzenton gewählt
    const played = { ...playedToSplit(makeChord("C", "maj"), [48, 64, 67, 72], "jazzPop"), top: 7 };
    expect(pinReason(played, "jazzPop")).toBe("manual");
  });

  it("eigene Töne: kein Bass-Grund, von Hand gesetzt", () => {
    expect(pinReason(split(makeChord("C", "maj"), { inversion: 1, pinned: true, customNotes: [48, 52, 55] }), "jazzPop")).toBe("manual");
  });
});
