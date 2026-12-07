import { describe, expect, it, vi } from "vitest";

// Tone und smplr brauchen Web Audio; SampleSink bekommt Attrappen.
vi.mock("tone", () => ({}));
vi.mock("smplr", () => ({}));

const { SampleSink } = await import("./samples");
const { PREVIEW_CUT_SECONDS } = await import("./sink");

interface FakeParam {
  value: number;
  log: string[];
  cancelScheduledValues(t: number): void;
  setValueAtTime(v: number, t: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
}

function setup(opts: { readonlyContext?: boolean } = {}) {
  const log: string[] = [];
  const gains: { gain: FakeParam }[] = [];
  const ctx = {
    currentTime: 5,
    createGain() {
      const gain: FakeParam = {
        value: 0.7,
        log,
        cancelScheduledValues: (t) => log.push(`gain${gains.indexOf(node)} cancel ${t}`),
        setValueAtTime: (v, t) => log.push(`gain${gains.indexOf(node)} set ${v} ${t}`),
        linearRampToValueAtTime: (v, t) => log.push(`gain${gains.indexOf(node)} ramp ${v} ${t}`),
      };
      const node = { gain };
      gains.push(node);
      return node;
    },
  };
  const events: Record<string, unknown>[] = [];
  const inst = {
    context: ctx as unknown,
    // Wie smplr: Stimmen im Lookahead synchron anlegen (Velocity-Gain und Hüllkurve) über this.context.
    start(ev: Record<string, unknown>) {
      events.push(ev);
      const c = this.context as typeof ctx;
      c.createGain();
      c.createGain();
      const id = ev.stopId;
      return (t?: number) => log.push(`stop ${id} ${t}`);
    },
    stop: () => log.push("alle aus"),
    dispose: () => {},
  };
  if (opts.readonlyContext) Object.defineProperty(inst, "context", { get: () => ctx });
  const trim = { disconnect: () => {} };
  const sink = new SampleSink(inst as never, ctx as never, trim as never);
  return { sink, inst, ctx, log, gains, events };
}

describe("SampleSink – Vorhören", () => {
  it("klingt mit der normalen Release-Zeit des Instruments aus (kein kurzes ampRelease)", () => {
    const { sink, events } = setup();
    sink.preview([60, 64], 1.2);
    expect(events).toHaveLength(2);
    for (const ev of events) {
      expect(ev.duration).toBe(1.2);
      expect(ev.ampRelease).toBeUndefined();
    }
  });

  it("stellt den Kontext des Instruments nach dem Anschlag wieder her", () => {
    const { sink, inst, ctx } = setup();
    sink.preview([60], 1.2);
    expect(inst.context).toBe(ctx);
  });

  it("Abbrechen: Stimmen stoppen, dann ihre Gains in ≈ 30 ms auf 0 rampen", () => {
    const { sink, log, ctx } = setup();
    sink.preview([60], 1.2);
    log.length = 0;
    ctx.currentTime = 5.4;
    sink.stopPreview();
    const end = 5.4 + PREVIEW_CUT_SECONDS;
    expect(log[0]).toBe(`stop 1 ${end}`);
    // Beide Gains der Stimme: aktuelle Höhe halten, linear auf 0 – nach dem Stopp, der die Hüllkurve neu plant.
    for (const g of [0, 1]) {
      expect(log).toContain(`gain${g} cancel 5.4`);
      expect(log).toContain(`gain${g} set 0.7 5.4`);
      expect(log).toContain(`gain${g} ramp 0 ${end}`);
    }
    expect(log.indexOf("gain0 cancel 5.4")).toBeGreaterThan(0);
    // Zweites Abbrechen ist wirkungslos.
    log.length = 0;
    sink.stopPreview();
    expect(log).toEqual([]);
  });

  it("ein neues Vorhören bricht das vorige ab", () => {
    const { sink, log, events } = setup();
    sink.preview([60], 1.2);
    log.length = 0;
    sink.preview([62], 1.2);
    expect(log[0]).toBe(`stop 1 ${5 + PREVIEW_CUT_SECONDS}`);
    expect(events).toHaveLength(2);
  });

  it("Wiedergabe-Töne werden nicht erfasst und nicht abgebrochen", () => {
    const { sink, log } = setup();
    sink.noteOn(48, 0.8, 5);
    sink.preview([60], 1.2);
    log.length = 0;
    sink.stopPreview();
    expect(log.some((l) => l.startsWith("stop 1 "))).toBe(false);
    expect(log.some((l) => l.startsWith("gain0 ") || l.startsWith("gain1 "))).toBe(false);
  });

  it("Rückfall, wenn smplr den Kontext nicht tauschen lässt: kurzes ampRelease beim Anschlag", () => {
    const { sink, events, log } = setup({ readonlyContext: true });
    expect(() => sink.preview([60], 1.2)).not.toThrow();
    expect(events[0].ampRelease).toBe(PREVIEW_CUT_SECONDS);
    log.length = 0;
    sink.stopPreview();
    expect(log).toEqual(["stop 1 5"]);
  });

  it("Strum: Anschläge gestaffelt; Abbrechen stoppt frühestens zum letzten Anschlag, Gains sofort auf 0", () => {
    const { sink, events, log } = setup();
    sink.preview([40, 47, 52], 1.2, 0.015);
    expect(events.map((e) => e.time)).toEqual([5, 5.015, 5.03]);
    log.length = 0;
    sink.stopPreview();
    const end = 5 + PREVIEW_CUT_SECONDS;
    expect(log.filter((l) => l.startsWith("stop "))).toEqual([1, 2, 3].map((id) => `stop ${id} ${Math.max(end, 5.03)}`));
    expect(log).toContain(`gain5 ramp 0 ${end}`);
  });
});

describe("Strum beim Vorhören und smplr-Lookahead", () => {
  it("der längste Strum (6 Saiten) liegt innerhalb des Lookaheads, in dem smplr Stimmen synchron anlegt", async () => {
    const { STRUM_MS } = await import("../pattern/render");
    // smplr legt nur Anschläge innerhalb seines Lookaheads sofort an (über inst.context, von captureGains erfasst);
    // spätere plant es per Timer – deren Gains entgingen captureGains, Abbrechen wäre dann nicht mehr kurz.
    const src = Object.values(
      import.meta.glob<string>("/node_modules/smplr/dist/index.mjs", { query: "?raw", import: "default", eager: true }),
    )[0];
    const lookahead = Number(src.match(/LOOKAHEAD_MS_DEFAULT = (\d+)/)?.[1]);
    expect(lookahead).toBe(200);
    expect(STRUM_MS * 5).toBeLessThan(lookahead);
  });
});
