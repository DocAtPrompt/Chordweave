import { describe, expect, it } from "vitest";
import { displayPosition, pausePosition, resumePosition, stopPosition } from "./pause";

const range = { start: 8, end: 24 };

describe("resumePosition", () => {
  it("ohne Pause am Bereichsanfang", () => {
    expect(resumePosition(null, range)).toBe(8);
  });

  it("setzt an der Pause-Position fort", () => {
    expect(resumePosition(13.5, range)).toBe(13.5);
    expect(resumePosition(8, range)).toBe(8);
  });

  it("Pause-Position vor dem Bereich → Bereichsanfang", () => {
    expect(resumePosition(4, range)).toBe(8);
  });

  it("Pause-Position am oder hinter dem Bereichsende → Bereichsanfang (z. B. nach Kürzen)", () => {
    expect(resumePosition(24, range)).toBe(8);
    expect(resumePosition(30, range)).toBe(8);
    expect(resumePosition(24 - 1e-12, range)).toBe(8);
  });

  it("ungültige Position → Bereichsanfang", () => {
    expect(resumePosition(Number.NaN, range)).toBe(8);
  });

  it("leerer Bereich → Bereichsanfang", () => {
    expect(resumePosition(0, { start: 0, end: 0 })).toBe(0);
  });
});

describe("pausePosition", () => {
  it("laufend: die Player-Position", () => {
    expect(pausePosition({ playing: true, position: 11.25, startedFrom: 8 })).toBe(11.25);
  });

  it("noch startend: die Startposition des Laufs", () => {
    expect(pausePosition({ playing: false, position: 3, startedFrom: 8 })).toBe(8);
  });

  it("Vorlauf vor dem Loop-Start (Clock) zählt als Anfang", () => {
    expect(pausePosition({ playing: true, position: -1, startedFrom: 0 })).toBe(0);
  });
});

describe("stopPosition", () => {
  it("Anfang des Abspielbereichs", () => {
    expect(stopPosition(range)).toBe(8);
    expect(stopPosition({ start: 0, end: 16 })).toBe(0);
  });
});

describe("displayPosition", () => {
  it("laufend: Player-Position", () => {
    expect(displayPosition({ playing: true, position: 10, paused: 12, range })).toBe(10);
  });

  it("pausiert: Fortsetzungs-Position", () => {
    expect(displayPosition({ playing: false, position: 10, paused: 12, range })).toBe(12);
    expect(displayPosition({ playing: false, position: 10, paused: 40, range })).toBe(8);
  });

  it("gestoppt: Bereichsanfang", () => {
    expect(displayPosition({ playing: false, position: 10, paused: null, range })).toBe(8);
  });
});
