import { describe, expect, it, vi } from "vitest";
import { MidiOutSink } from "./midiOut";

/** Fake-Freigabe mit einem Ausgang, der gesendete Nachrichten mitschreibt. */
function setup() {
  const sent: number[][] = [];
  const output = { id: "out", name: "Synth", send: (data: number[]) => sent.push([...data]) };
  const access = { outputs: new Map([["out", output]]), addEventListener: () => {} } as unknown as MIDIAccess;
  const m = new MidiOutSink();
  m.attach(access, () => {});
  m.select("out");
  sent.length = 0;
  return { m, sent };
}

describe("MidiOutSink – Live-Töne", () => {
  it("lässt gehaltene Live-Töne beim Stopp der Wiedergabe klingen (kein Note-Off, kein All Notes Off)", () => {
    const { m, sent } = setup();
    m.liveOn(60, 0.8);
    m.liveOn(64, 0.8);
    expect(sent).toEqual([[0x90, 60, 102], [0x90, 64, 102]]);
    sent.length = 0;
    m.allOff();
    expect(sent).toEqual([]);
    m.liveOff(60);
    m.liveOff(64);
    expect(sent).toEqual([[0x80, 60, 0], [0x80, 64, 0]]);
    sent.length = 0;
    m.allOff();
    expect(sent).toEqual([[0xb0, 123, 0]]);
  });
});

describe("MidiOutSink – Vorhören", () => {
  it("stopPreview beendet die Vorhör-Töne sofort per Note-Off, das spätere Ende sendet nichts mehr", () => {
    vi.useFakeTimers();
    try {
      const { m, sent } = setup();
      m.preview([60, 64], 1.2);
      expect(sent).toEqual([[0x90, 60, 102], [0x90, 64, 102]]);
      sent.length = 0;
      m.stopPreview();
      expect(sent).toEqual([[0x80, 60, 0], [0x80, 64, 0]]);
      sent.length = 0;
      vi.advanceTimersByTime(2000);
      expect(sent).toEqual([]);
      m.stopPreview();
      expect(sent).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stopPreview lässt Live-Töne klingen", () => {
    const { m, sent } = setup();
    m.liveOn(67, 0.8);
    m.preview([60], 1.2);
    sent.length = 0;
    m.stopPreview();
    expect(sent).toEqual([[0x80, 60, 0]]);
  });
});

/** Ausgang, der jede Nachricht mit Zeitstempel und Sendezeit mitschreibt (Fake-Timer inkl. performance.now). */
function stamped() {
  const log: { data: number[]; ts: number | undefined; at: number }[] = [];
  const output = {
    id: "out", name: "Synth",
    send: (data: number[], ts?: number) => log.push({ data: [...data], ts, at: performance.now() }),
  };
  const access = { outputs: new Map([["out", output]]), addEventListener: () => {} } as unknown as MIDIAccess;
  const m = new MidiOutSink();
  m.attach(access, () => {});
  m.select("out");
  log.length = 0;
  return { m, log };
}

const G = [43, 47, 50, 55, 62, 67];

describe("MidiOutSink – Vorhören mit Strum", () => {
  it("sendet die Saiten zur Echtzeit nacheinander, nie mit Zukunftszeitstempel", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, log } = stamped();
      const t0 = performance.now();
      m.preview(G, 1.2, 0.015);
      expect(log.map((l) => l.data)).toEqual([[0x90, 43, 102]]);
      vi.advanceTimersByTime(100);
      expect(log.filter((l) => l.data[0] === 0x90).map((l) => [l.data[1], l.at - t0])).toEqual(
        G.map((n, i) => [n, i * 15]),
      );
      vi.advanceTimersByTime(2000);
      expect(log.filter((l) => l.data[0] === 0x80).map((l) => l.data[1])).toEqual(G);
      for (const l of log) expect(l.ts ?? l.at).toBeLessThanOrEqual(l.at);
    } finally {
      vi.useRealTimers();
    }
  });

  it("abgebrochener Strum: keine ausstehenden Saiten mehr, der neue gleiche Ton wird nicht abgeschnitten", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, log } = stamped();
      const t0 = performance.now();
      m.preview(G, 1.2, 0.015); // G-Dur geschlagen
      vi.advanceTimersByTime(10);
      m.preview([50, 57, 62, 66], 1.2, 0); // 10 ms später D-Dur als Block
      vi.advanceTimersByTime(3000);
      // Kein Note-Off/On mit Zukunftszeit
      for (const l of log) expect(l.ts ?? l.at).toBeLessThanOrEqual(l.at);
      // Keine Pings der ausstehenden Saiten 47, 55, 67
      for (const n of [47, 55, 67]) expect(log.filter((l) => l.data[1] === n)).toEqual([]);
      // Bereits angeschlagene Saite 43 endet beim Abbruch
      expect(log.filter((l) => l.data[1] === 43).map((l) => [l.data[0], l.at - t0])).toEqual([[0x90, 0], [0x80, 10]]);
      // 62: genau ein Note-On (neu, bei 10 ms) und ein Note-Off am Ende des neuen Vorhörens
      expect(log.filter((l) => l.data[1] === 62).map((l) => [l.data[0], l.at - t0])).toEqual([[0x90, 10], [0x80, 1210]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("abgebrochener Strum: ein danach gehaltener Live-Ton wird nicht abgeschnitten", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, log } = stamped();
      m.preview(G, 1.2, 0.015);
      vi.advanceTimersByTime(10);
      m.stopPreview(); // Trigger beginnt
      m.liveOn(62, 0.8);
      vi.advanceTimersByTime(3000);
      expect(log.filter((l) => l.data[1] === 62).map((l) => l.data[0])).toEqual([0x90]);
      for (const n of [47, 50, 55, 67]) expect(log.filter((l) => l.data[1] === n)).toEqual([]);
      m.allOff(); // Wiedergabe-Stopp lässt den Live-Ton klingen, auch nach einem Strum
      expect(log.filter((l) => l.data[1] === 62).map((l) => l.data[0])).toEqual([0x90]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("allOff bricht ausstehende Saiten ab", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, log } = stamped();
      m.preview(G, 1.2, 0.015);
      vi.advanceTimersByTime(20);
      m.allOff();
      log.length = 0;
      vi.advanceTimersByTime(3000);
      expect(log).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stumm mitten im Strum: keine weiteren Saiten, die angeschlagenen enden trotzdem", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const { m, log } = stamped();
      m.preview(G, 1.2, 0.015);
      vi.advanceTimersByTime(20); // 43 und 47 angeschlagen
      m.muted = true;
      vi.advanceTimersByTime(3000);
      expect(log.filter((l) => l.data[0] === 0x90).map((l) => l.data[1])).toEqual([43, 47]);
      expect(log.filter((l) => l.data[0] === 0x80).map((l) => l.data[1])).toEqual([43, 47]);
    } finally {
      vi.useRealTimers();
    }
  });
});
