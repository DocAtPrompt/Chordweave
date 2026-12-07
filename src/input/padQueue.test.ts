import { describe, expect, it } from "vitest";
import type { ScheduledNote } from "../transport/events";
import { NoteQueue } from "./padQueue";
import { PadPattern } from "./padPattern";
import { presetCopy } from "../pattern/presets";
import { makeChord } from "../theory";

const on = (time: number, midi: number): ScheduledNote => ({ time, midi, velocity: 0.8, type: "on" });
const off = (time: number, midi: number): ScheduledNote => ({ time, midi, velocity: 0, type: "off" });

describe("NoteQueue", () => {
  it("gibt nur Bevorstehendes heraus, Off vor On bei gleicher Zeit", () => {
    const q = new NoteQueue();
    q.add([on(1, 60), off(1, 60), on(0.5, 64)]);
    expect(q.take(1)).toEqual([on(0.5, 64)]);
    expect(q.take(1.0001)).toEqual([off(1, 60), on(1, 60)]);
    expect(q.size).toBe(0);
  });
  it("nimmt Geplantes zurück und meldet Unbekanntes", () => {
    const q = new NoteQueue();
    q.add([on(2, 60), off(2.5, 60), on(3, 60)]);
    expect(q.cancel([off(2.5, 60), on(9, 61)])).toEqual([on(9, 61)]);
    expect(q.take(10)).toEqual([on(2, 60), on(3, 60)]);
  });
  it("behält Ereignisse knapp (innerhalb der Toleranz von PadPattern) vor `until` – sie gelten dort als ab `until`", () => {
    const q = new NoteQueue();
    q.add([on(1, 60), off(2, 60)]);
    expect(q.take(1 + 1e-12)).toEqual([]);
    expect(q.take(2 + 1e-12)).toEqual([on(1, 60)]);
  });
});

// Vertrag zwischen PadPattern und Warteschlange: Was PadPattern am Ende des ausgegebenen Fensters zurücknimmt, liegt
// noch in der Warteschlange; was soundingAt als noch offen meldet, hat sein Off noch dort. Das Fensterende liegt hier
// nur um Rundungsfehler hinter einem Ereignis (so beim Pumpen mit 120 ms Vorlauf gemessen).
describe("NoteQueue mit PadPattern: Fensterende knapp hinter einem Ereignis", () => {
  const C = makeChord("C", "maj");
  /** PadPattern „Viertel“ ab 0, bis 4 Beats geplant, alles in der Warteschlange. */
  function setup(): { pad: PadPattern; q: NoteQueue; events: ScheduledNote[] } {
    const pad = new PadPattern(presetCopy("quarters"), { bpm: 120 });
    pad.start(C, 1, 0);
    const events = pad.advance(4);
    const q = new NoteQueue();
    q.add(events);
    return { pad, q, events };
  }

  it("ein schon ausgegebenes Off gilt nicht als offen (sonst Neu-Anschlag ohne Off)", () => {
    for (const ev of setup().events.filter((e) => e.type === "off")) {
      const { pad, q } = setup();
      const until = ev.time + 1e-12;
      const taken = q.take(until);
      const open = pad.soundingAt(until).map((n) => n.midi);
      const offTaken = taken.some((e) => e.type === "off" && e.midi === ev.midi && e.time === ev.time);
      expect(offTaken && open.includes(ev.midi), `Off ${ev.midi} @${ev.time}`).toBe(false);
    }
  });

  it("Loslassen am Fensterende nimmt nichts zurück, was schon ausgegeben ist (sonst On ohne Off)", () => {
    for (const ev of setup().events.filter((e) => e.type === "on")) {
      const { pad, q } = setup();
      const until = ev.time + 1e-12;
      q.take(until);
      const change = pad.release(until);
      expect(q.cancel(change.cancel), `On ${ev.midi} @${ev.time}`).toEqual([]);
    }
  });
});
