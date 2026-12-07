import { describe, expect, it } from "vitest";
import { parseMessage } from "./messages";
import { ThruNotes, thruBytes } from "./thru";

const msg = (bytes: number[]) => parseMessage(bytes)!;

describe("thruBytes", () => {
  it("setzt Note an/aus auf den Kanal des Ausgangs", () => {
    expect(thruBytes(msg([0x93, 60, 100]), 1)).toEqual([0x90, 60, 100]);
    expect(thruBytes(msg([0x80, 60, 40]), 10)).toEqual([0x89, 60, 40]);
    // Velocity 0 ist Note-Off
    expect(thruBytes(msg([0x90, 60, 0]), 2)).toEqual([0x81, 60, 0]);
  });

  it("gibt Controller und Pitchbend weiter, Program Change nicht", () => {
    expect(thruBytes(msg([0xb0, 64, 127]), 3)).toEqual([0xb2, 64, 127]);
    expect(thruBytes(msg([0xb5, 1, 30]), 1)).toEqual([0xb0, 1, 30]);
    expect(thruBytes(msg([0xe0, 0x12, 0x34]), 1)).toEqual([0xe0, 0x12, 0x34]);
    expect(thruBytes(msg([0xc0, 5]), 1)).toBeNull();
  });
});

describe("ThruNotes", () => {
  it("merkt gehaltene Töne und löst sie samt Pedal", () => {
    const t = new ThruNotes();
    t.track([0x90, 60, 100]);
    t.track([0x90, 64, 100]);
    t.track([0x80, 64, 0]);
    t.track([0xb0, 64, 127]);
    expect(t.has(1, 60)).toBe(true);
    expect(t.has(1, 64)).toBe(false);
    expect(t.busy(1)).toBe(true);
    expect(t.busy(2)).toBe(false);
    expect(t.releaseAll()).toEqual([[0x80, 60, 0], [0xb0, 64, 0]]);
    expect(t.busy(1)).toBe(false);
    expect(t.releaseAll()).toEqual([]);
  });

  it("wertet Note-On mit Velocity 0 als Note-Off und ignoriert Unbekanntes", () => {
    const t = new ThruNotes();
    t.track([0x91, 50, 90]);
    t.track([0x91, 50, 0]);
    t.track([0xf8]);
    t.track([]);
    expect(t.busy(2)).toBe(false);
  });
});
