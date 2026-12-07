import { describe, expect, it, vi } from "vitest";

// Neu-Anschlag nach dem Stopp der Wiedergabe: der gehaltene Ton (Mithören, Live-Akkord) wird kurz nach dem allOff neu
// angeschlagen – in der Zukunft (Lookahead). Ein Note-Off „jetzt“ läge davor, der SynthSink fände den Anschlag noch
// nicht und der Ton hinge. releaseAfter legt das Note-Off hinter den Anschlag.
const fake = vi.hoisted(() => {
  const log: string[] = [];
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nextId = 1;
  const ctx = {
    time: 5.1,
    now: () => ctx.time,
    setTimeout: (fn: () => void, delay: number) => {
      const id = nextId++;
      timers.set(id, { at: ctx.time + delay, fn });
      return id;
    },
    clearTimeout: (id: number) => void timers.delete(id),
  };
  /** Zeitgeber in der Reihenfolge ihrer Zeit auslösen (wie die Timeline der Tone-Zeitgeber). */
  const runTimers = () => {
    const due = [...timers.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [id, t] of due) {
      timers.delete(id);
      t.fn();
    }
  };
  class PolySynth {
    activeVoices = 0;
    volume = { value: 0 };
    connect() { return this; }
    triggerAttack(f: number, t: number) { log.push(`an ${f} ${t.toFixed(3)}`); }
    triggerRelease(f: number, t: number) { log.push(`los ${f} ${t.toFixed(3)}`); }
    releaseAll() {}
    get() { return { envelope: { release: 1 } }; }
    set() {}
    dispose() {}
  }
  return { log, timers, ctx, runTimers, PolySynth };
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
const { RELEASE_AFTER_STRIKE, RESTRIKE_DELAY, RestrikeTimes, releaseAfter } = await import("./restrike");

describe("releaseAfter: Note-Off nie vor dem eigenen Anschlag", () => {
  it("längst angeschlagen: jetzt", () => {
    expect(releaseAfter(10, 4)).toBe(10);
  });
  it("Anschlag noch geplant (Neu-Anschlag im Lookahead): knapp dahinter", () => {
    expect(releaseAfter(10, 10.11)).toBeCloseTo(10.11 + RELEASE_AFTER_STRIKE, 9);
  });
  it("Anschlag zur selben Zeit: knapp dahinter (ein Lösen genau beim Anschlag überginge die Hüllkurve, Wert 0)", () => {
    expect(releaseAfter(10, 10)).toBeGreaterThan(10);
  });
  it("der Abstand ist kurz gegen den Neu-Anschlag", () => {
    expect(RELEASE_AFTER_STRIKE).toBeGreaterThan(0);
    expect(RELEASE_AFTER_STRIKE).toBeLessThan(RESTRIKE_DELAY);
  });
});

describe("SynthSink: Neu-Anschlag und Loslassen kurz danach", () => {
  it("Note-Off bei immediate vor dem geplanten Anschlag hängt (Ausgangslage ohne releaseAfter)", () => {
    fake.log.length = 0;
    const sink = new SynthSink("lead", {} as never);
    sink.noteOn(72, 0.8, fake.ctx.now() + RESTRIKE_DELAY);
    sink.noteOff(72, fake.ctx.now() - 0.1);
    fake.runTimers();
    expect(fake.log).toEqual(["an 72 5.110"]);
  });

  it("Note-Off über releaseAfter löst den neu angeschlagenen Ton", () => {
    fake.log.length = 0;
    const sink = new SynthSink("lead", {} as never);
    const struck = fake.ctx.now() + RESTRIKE_DELAY;
    sink.noteOn(72, 0.8, struck);
    sink.noteOff(72, releaseAfter(fake.ctx.now() - 0.1, struck));
    fake.runTimers();
    expect(fake.log).toEqual(["an 72 5.110", "los 72 5.111"]);
  });
});

describe("RestrikeTimes: vorausgeplante Note-Offs neu angeschlagener Töne (Pattern-Schalter)", () => {
  it("das nächste Note-Off eines neu angeschlagenen Tons liegt hinter dem Anschlag, danach wieder wie geplant", () => {
    const r = new RestrikeTimes();
    r.struck(60, 2.11);
    expect(r.offTime(60, 2.05)).toBeCloseTo(2.11 + RELEASE_AFTER_STRIKE, 9);
    expect(r.offTime(60, 2.05)).toBe(2.05);
  });
  it("andere Töne und spätere Note-Offs bleiben unverändert", () => {
    const r = new RestrikeTimes();
    r.struck(60, 2.11);
    expect(r.offTime(64, 2.05)).toBe(2.05);
    expect(r.offTime(60, 2.5)).toBe(2.5);
  });
  it("ein On desselben Tons vor dem Neu-Anschlag folgt hinter dessen Off (Legato-Wechsel im Fenster)", () => {
    const r = new RestrikeTimes();
    r.struck(60, 2.11);
    const off = r.offTime(60, 2.05);
    expect(off).toBeCloseTo(2.11 + RELEASE_AFTER_STRIKE, 9);
    expect(r.onTime(60, 2.05)).toBe(off); // gleiche Zeit, nach dem Off ausgegeben
    expect(r.onTime(60, 2.05)).toBe(2.05); // verbraucht
    expect(r.offTime(60, 2.3)).toBe(2.3);
  });
  it("ein verschobenes On: das nächste Off desselben Tons liegt dahinter (eigenes Off vor dem verschobenen On)", () => {
    // arpUp16, Wechsel C → C7 im Fenster vor dem Neu-Anschlag @0,9795: Off und On des Wechsels @0,8958 rücken auf
    // 0,9805, das eigene Off des neuen Ons wäre @0,98 geplant – davor, an MIDI-Out hinge der Ton
    const r = new RestrikeTimes();
    r.struck(60, 0.9795);
    const off = r.offTime(60, 0.8958);
    const on = r.onTime(60, 0.8958);
    expect(on).toBe(off);
    const own = r.offTime(60, 0.98);
    expect(own).toBeCloseTo(on + RELEASE_AFTER_STRIKE, 9);
    expect(own).toBeGreaterThan(on);
    expect(r.offTime(60, 1.2)).toBe(1.2); // danach wieder wie geplant
    expect(r.onTime(60, 1.25)).toBe(1.25);
  });
  it("Ons ohne Neu-Anschlag, spätere Ons und Ons vor dem Off bleiben unverändert", () => {
    const r = new RestrikeTimes();
    expect(r.onTime(60, 2.05)).toBe(2.05);
    r.struck(60, 2.11);
    r.struck(64, 2.11);
    expect(r.onTime(60, 2.05)).toBe(2.05); // Off noch nicht ausgegeben: der Neu-Anschlag bleibt offen
    expect(r.offTime(60, 2.05)).toBeCloseTo(2.11 + RELEASE_AFTER_STRIKE, 9);
    r.offTime(64, 2.5);
    expect(r.onTime(64, 2.6)).toBe(2.6);
  });
  it("clear vergisst die Neu-Anschläge", () => {
    const r = new RestrikeTimes();
    r.struck(60, 2.11);
    r.clear();
    expect(r.offTime(60, 2.05)).toBe(2.05);
  });
});
