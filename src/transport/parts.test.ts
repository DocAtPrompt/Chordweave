import { describe, expect, it } from "vitest";
import { melodyEvents, toScheduled } from "./events";
import { PartRouter, type PartSink } from "./parts";

function sink(name: string, log: string[], silence = false): PartSink {
  return {
    noteOn: (m) => log.push(`${name} on ${m}`),
    noteOff: (m) => log.push(`${name} off ${m}`),
    allOff: () => log.push(`${name} allOff`),
    ...(silence ? { silence: () => log.push(`${name} silence`) } : {}),
  };
}

describe("melodyEvents und toScheduled", () => {
  it("Melodie-Noten mit Lücke vor dem Ende, Anschlag 0–1, Spur „melody“; geplant mit Kennzeichen", () => {
    const ev = melodyEvents([{ start: 1, beats: 0.25, pitch: 72, velocity: 127 }, { start: 1.25, beats: 1, pitch: 72, velocity: 64 }]);
    expect(ev).toEqual([
      { midi: 72, time: 1, duration: 0.23, velocity: 1, part: "melody" },
      { midi: 72, time: 1.25, duration: 0.98, velocity: 64 / 127, part: "melody" },
    ]);
    const sch = toScheduled(ev);
    expect(sch.map((e) => [e.time, e.type, e.melody])).toEqual([
      [1, "on", true], [1.23, "off", true], [1.25, "on", true], [2.23, "off", true],
    ]);
    // Akkord-Ereignisse ohne Kennzeichen (wie ohne Melodie)
    expect(toScheduled([{ midi: 60, time: 0, duration: 1, velocity: 0.8 }])[0]).toEqual({ time: 0, midi: 60, velocity: 0.8, type: "on" });
  });
});

describe("PartRouter – Akkorde und Melodie getrennt", () => {
  it("verteilt nach Teil; ohne eigene Melodie-Ausgänge über die der Akkorde", () => {
    const log: string[] = [];
    const r = new PartRouter([sink("A", log)], [sink("M", log)]);
    r.dispatch({ midi: 60, velocity: 1, type: "on" }, 0);
    r.dispatch({ midi: 72, velocity: 1, type: "on", melody: true }, 0);
    expect(log).toEqual(["A on 60", "M on 72"]);
    const log2: string[] = [];
    new PartRouter([sink("A", log2)]).dispatch({ midi: 72, velocity: 1, type: "on", melody: true }, 0);
    expect(log2).toEqual(["A on 72"]);
  });

  it("stummer Teil: keine Anschläge, Note-Offs gehen weiter (kein hängender Ton)", () => {
    const log: string[] = [];
    const muted = { chords: false, melody: true };
    const r = new PartRouter([sink("A", log)], [sink("M", log)], (p) => muted[p]);
    r.dispatch({ midi: 72, velocity: 1, type: "on", melody: true }, 0);
    r.dispatch({ midi: 72, velocity: 0, type: "off", melody: true }, 1);
    r.dispatch({ midi: 60, velocity: 1, type: "on" }, 0);
    expect(log).toEqual(["M off 72", "A on 60"]);
  });

  it("silence nutzt `silence` des Ausgangs, sonst allOff; all() ohne Doppelte", () => {
    const log: string[] = [];
    const a = sink("A", log);
    const r = new PartRouter([a, sink("MIDI", log, true)], [sink("M", log), a]);
    r.silence("chords");
    expect(log).toEqual(["A allOff", "MIDI silence"]);
    expect(r.all().length).toBe(3);
  });
});
