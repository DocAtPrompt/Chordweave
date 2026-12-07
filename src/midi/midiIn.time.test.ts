import { describe, expect, it } from "vitest";
import { MidiIn, messageTime } from "./midiIn";

describe("Zeitstempel der MIDI-Noten", () => {
  it("Zeitstempel der Nachricht, sonst jetzt; unplausible (fehlend, 0, weit weg) → jetzt", () => {
    expect(messageTime(990, 1000)).toBe(990);
    expect(messageTime(undefined, 1000)).toBe(1000);
    expect(messageTime(0, 5000)).toBe(5000);
    expect(messageTime(Number.NaN, 1000)).toBe(1000);
    expect(messageTime(1000 + 5000, 1000)).toBe(1000);
    expect(messageTime(1000 - 60000, 1000)).toBe(1000);
  });

  it("onMessage bekommt den Zeitstempel als viertes Argument (auch beim Simulieren)", () => {
    const got: number[] = [];
    const m = new MidiIn((_msg, _id, _name, ts) => got.push(ts), () => {}, { now: () => 2000 });
    m.receive([0x90, 60, 100], "p", 1990);
    m.receive([0x80, 60, 0], "p");
    expect(got).toEqual([1990, 2000]);
  });
});
