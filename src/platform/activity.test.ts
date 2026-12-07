import { describe, expect, it, vi } from "vitest";
import { ActivityGate, activityNeeded, isActivityMessage } from "./activity";

describe("ActivityGate", () => {
  it("schaltet sofort ein und erst nach dem Nachlauf aus", () => {
    vi.useFakeTimers();
    const calls: boolean[] = [];
    const g = new ActivityGate((on) => calls.push(on), 1000);
    g.update(true);
    g.update(true);
    expect(calls).toEqual([true]);
    g.update(false);
    vi.advanceTimersByTime(999);
    expect(calls).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual([true, false]);
    vi.useRealTimers();
  });

  it("ein neuer Anlass im Nachlauf hält die Aktivität ohne Umschalten", () => {
    vi.useFakeTimers();
    const calls: boolean[] = [];
    const g = new ActivityGate((on) => calls.push(on), 1000);
    g.update(true);
    g.update(false);
    vi.advanceTimersByTime(500);
    g.update(true);
    vi.advanceTimersByTime(5000);
    expect(calls).toEqual([true]);
    vi.useRealTimers();
  });

  it("ohne Anlass passiert nichts", () => {
    const calls: boolean[] = [];
    new ActivityGate((on) => calls.push(on), 1000).update(false);
    expect(calls).toEqual([]);
  });
});

describe("Live-Spiel hält die Aktivität", () => {
  it("nur gespielte Nachrichten, nicht Clock, Active Sensing und andere Echtzeit-Bytes", () => {
    expect(isActivityMessage(new Uint8Array([0x90, 60, 100]))).toBe(true);
    expect(isActivityMessage(new Uint8Array([0xb0, 1, 64]))).toBe(true);
    expect(isActivityMessage(new Uint8Array([0xf2, 0, 0]))).toBe(true);
    expect(isActivityMessage(new Uint8Array([0xf8]))).toBe(false);
    expect(isActivityMessage(new Uint8Array([0xfa]))).toBe(false);
    expect(isActivityMessage(new Uint8Array([0xfe]))).toBe(false);
    expect(isActivityMessage(new Uint8Array([]))).toBe(false);
    expect(isActivityMessage(null)).toBe(false);
  });
});

describe("activityNeeded", () => {
  const idle = { playing: false, recording: false, clockRunning: false, holding: false };
  it("ohne Anlass keine Aktivität", () => {
    expect(activityNeeded(idle)).toBe(false);
  });
  it("Wiedergabe, Aufnahme, laufende Clock und gehaltene Live-Akkorde (auch per Pattern-Schalter) halten sie", () => {
    for (const k of ["playing", "recording", "clockRunning", "holding"] as const) {
      expect(activityNeeded({ ...idle, [k]: true })).toBe(true);
    }
  });
});
