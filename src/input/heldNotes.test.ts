import { describe, expect, it } from "vitest";
import { HeldNotes } from "./heldNotes";

describe("HeldNotes", () => {
  it("führt gehaltene Töne je Quelle und liefert die Vereinigung sortiert", () => {
    const h = new HeldNotes();
    expect(h.press("midi", 64)).toBe(true);
    expect(h.press("midi", 60)).toBe(true);
    expect(h.press("keys", 60)).toBe(true);
    expect(h.press("midi", 60)).toBe(false);
    expect(h.notes()).toEqual([60, 64]);
    expect(h.notes("midi")).toEqual([60, 64]);
    expect(h.notes("keys")).toEqual([60]);
  });
  it("löst einzelne Töne; die Vereinigung behält Töne der anderen Quelle", () => {
    const h = new HeldNotes();
    h.press("midi", 60);
    h.press("keys", 60);
    expect(h.release("midi", 60)).toBe(true);
    expect(h.release("midi", 60)).toBe(false);
    expect(h.notes()).toEqual([60]);
  });
  it("ersetzt alle Töne einer Quelle (Tastatur-Akkord) und meldet Änderungen", () => {
    const h = new HeldNotes();
    expect(h.set("keys", [60, 64, 67])).toBe(true);
    expect(h.set("keys", [67, 64, 60])).toBe(false);
    expect(h.set("keys", [62, 65, 69])).toBe(true);
    expect(h.notes()).toEqual([62, 65, 69]);
  });
  it("löst alle Töne einer Quelle oder aller Quellen und gibt sie zurück", () => {
    const h = new HeldNotes();
    h.set("keys", [60, 64]);
    h.press("midi", 50);
    expect(h.releaseAll("keys")).toEqual([60, 64]);
    expect(h.notes()).toEqual([50]);
    h.press("keys", 70);
    expect(h.releaseAll()).toEqual([50, 70]);
    expect(h.notes()).toEqual([]);
    expect(h.size).toBe(0);
  });
  it("ignoriert ungültige Notennummern", () => {
    const h = new HeldNotes();
    expect(h.press("midi", 128)).toBe(false);
    expect(h.press("midi", -1)).toBe(false);
    expect(h.press("midi", 1.5)).toBe(false);
    expect(h.set("keys", [60, 200])).toBe(true);
    expect(h.notes()).toEqual([60]);
  });
});
