import { describe, expect, it } from "vitest";
import { midiIndicator, recordAction, recordGrids, type MidiIndicatorInput } from "./barStatus";

const base: MidiIndicatorInput = {
  status: "ready",
  portId: "out-1",
  muted: false,
  thru: false,
  echoInput: false,
  clockMode: "off",
  clockRunning: false,
  clockLost: false,
};

describe("MIDI-Knopf der Kopfleiste: Zustand", () => {
  it("nicht verbunden, nicht verfügbar, verbunden ohne bzw. mit Ausgang", () => {
    expect(midiIndicator({ ...base, status: "idle" }).state).toBe("idle");
    expect(midiIndicator({ ...base, status: "unsupported" }).state).toBe("unavailable");
    expect(midiIndicator({ ...base, status: "denied" }).state).toBe("unavailable");
    expect(midiIndicator({ ...base, portId: "" }).state).toBe("ready");
    expect(midiIndicator(base).state).toBe("output");
  });

  it("stumm nur, wenn ein Ausgang gesendet hätte", () => {
    expect(midiIndicator({ ...base, muted: true }).muted).toBe(true);
    expect(midiIndicator({ ...base, muted: true, portId: "" }).muted).toBe(false);
    expect(midiIndicator({ ...base, muted: true, status: "idle" }).muted).toBe(false);
  });

  it("Warnungen wie die Hinweise der Eingabe-Leiste: Thru-Echo vor Thru ohne Ausgang, verweigert, Clock verloren", () => {
    expect(midiIndicator(base).warn).toBeNull();
    expect(midiIndicator({ ...base, thru: true }).warn).toBeNull();
    expect(midiIndicator({ ...base, thru: true, echoInput: true }).warn).toBe("thruEcho");
    expect(midiIndicator({ ...base, thru: true, portId: "" }).warn).toBe("thruNoOutput");
    expect(midiIndicator({ ...base, thru: true, echoInput: true, portId: "" }).warn).toBe("thruEcho");
    expect(midiIndicator({ ...base, status: "denied" }).warn).toBe("denied");
    // Ohne Web MIDI ist das kein Fehler (Tastatur-Spiel geht), also keine Warnung.
    expect(midiIndicator({ ...base, status: "unsupported" }).warn).toBeNull();
    expect(midiIndicator({ ...base, clockMode: "follow", clockLost: true }).warn).toBe("clockLost");
    // „verloren“ zählt nur, solange die DAW nicht wieder läuft (wie die Anzeige der Position).
    expect(midiIndicator({ ...base, clockMode: "follow", clockLost: true, clockRunning: true }).warn).toBeNull();
    // Ohne MIDI keine Thru-Warnung (der Hinweis „nicht verbunden“ steht im Popover).
    expect(midiIndicator({ ...base, status: "idle", thru: true, portId: "" }).warn).toBeNull();
  });

  it("Clock: aus, wartet, läuft", () => {
    expect(midiIndicator(base).clock).toBe("off");
    expect(midiIndicator({ ...base, clockMode: "follow" }).clock).toBe("waiting");
    expect(midiIndicator({ ...base, clockMode: "follow", clockRunning: true }).clock).toBe("running");
  });
});

describe("● Aufnahme mit Umschalter Akkorde | Melodie", () => {
  it("startet die gewählte Art, beendet jede laufende Aufnahme", () => {
    expect(recordAction("chords", false)).toBe("chords");
    expect(recordAction("melody", false)).toBe("melody");
    expect(recordAction("chords", true)).toBe("stop");
    expect(recordAction("melody", true)).toBe("stop");
  });

  it("Raster passend zur Art (wie heute)", () => {
    expect(recordGrids("chords")).toEqual(["eighth", "beat", "half", "bar"]);
    expect(recordGrids("melody")).toEqual(["sixteenth", "eighth", "beat"]);
  });
});
