import { describe, expect, it, vi } from "vitest";

// Tone braucht Web Audio; der Synth bekommt Attrappen (PolySynth schreibt Anschläge und Lösen mit).
const fake = vi.hoisted(() => {
  const log: string[] = [];
  const timers = new Map<number, () => void>();
  let nextId = 1;
  const ctx = {
    time: 5,
    now: () => ctx.time,
    setTimeout: (fn: () => void) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id: number) => void timers.delete(id),
  };
  class PolySynth {
    activeVoices = 0;
    volume = { value: 0 };
    connect() {
      return this;
    }
    triggerAttack(freq: number, time: number) {
      log.push(`an ${freq} ${time}`);
      this.activeVoices++;
    }
    triggerRelease() {}
    releaseAll(time?: number) {
      log.push(`alle los ${time}`);
      this.activeVoices = 0;
    }
    get() {
      return { envelope: { release: 1 } };
    }
    set() {}
    dispose() {}
  }
  return { log, timers, ctx, PolySynth };
});

vi.mock("tone", () => ({
  PolySynth: fake.PolySynth,
  Synth: class {},
  FMSynth: class {},
  MonoSynth: class {},
  Frequency: (m: number) => ({ toFrequency: () => m }),
  getContext: () => fake.ctx,
}));

const { SynthSink } = await import("./synth");

describe("SynthSink – Vorhören", () => {
  it("Strum wird als Blockakkord gespielt: alle Anschläge sofort, Abbrechen löst alle Stimmen jetzt", () => {
    fake.log.length = 0;
    const sink = new SynthSink("keys", {} as never);
    sink.preview([40, 47, 52], 1.2, 0.015);
    expect(fake.log).toEqual(["an 40 5", "an 47 5", "an 52 5"]);
    fake.log.length = 0;
    // Abbruch nach 10 ms: keine später geplanten (nicht abbrechbaren) Anschläge, die danach noch hängen könnten
    fake.ctx.time = 5.01;
    sink.stopPreview();
    expect(fake.log).toEqual(["alle los 5.01"]);
  });
});
