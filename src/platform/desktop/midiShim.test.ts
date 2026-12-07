import { describe, expect, it, vi } from "vitest";
import { createMidiAccess, drainMidiShim, installMidiShim, validateMidiData, type MidiTransport, type PortInfo, type TransportEvent, type TransportOp } from "./midiShim";

const PORTS: PortInfo[] = [
  { id: "in-1", name: "MPK mini 3", manufacturer: "AKAI", kind: "input" },
  { id: "chordweave-in", name: "Chordweave In", manufacturer: "", kind: "input" },
  { id: "out-7", name: "IAC-Treiber Bus 1", manufacturer: "Apple", kind: "output" },
  { id: "chordweave-out", name: "Chordweave", manufacturer: "", kind: "output" },
];

/** Gespielte Rust-Seite: Host-Zeit = App-Zeit + 1000 ms. */
function fakeTransport(ports = PORTS) {
  let perf = 50;
  let emit: (e: TransportEvent) => void = () => {};
  const runs: TransportOp[][] = [];
  let release: (() => void) | null = null;
  let hold = false;
  const transport: MidiTransport = {
    start: async (onEvent) => {
      emit = onEvent;
      return { ports, now: perf + 1000 };
    },
    now: async () => perf + 1000,
    run: (ops) => {
      runs.push(ops);
      if (!hold) return Promise.resolve();
      return new Promise<void>((r) => (release = r));
    },
  };
  return {
    transport,
    runs,
    perfNow: () => perf,
    setPerf: (v: number) => (perf = v),
    emit: (e: TransportEvent) => emit(e),
    holdRuns: () => (hold = true),
    releaseRun: () => {
      hold = false;
      release?.();
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function setup(ports = PORTS) {
  const f = fakeTransport(ports);
  // Die gespielte App-Zeit ist exakt (kein 1-ms-Raster).
  const shim = await createMidiAccess(f.transport, { perfNow: f.perfNow, resyncMs: 0, resolutionMs: 0 });
  return { ...f, access: shim.access, shim };
}

describe("MIDI-Nachbildung", () => {
  it("bildet Anschlüsse als Ein- und Ausgänge ab", async () => {
    const { access } = await setup();
    expect([...access.inputs.values()].map((p) => [p.id, p.name, p.state])).toEqual([
      ["in-1", "MPK mini 3", "connected"],
      ["chordweave-in", "Chordweave In", "connected"],
    ]);
    expect([...access.outputs.values()].map((p) => p.name)).toEqual(["IAC-Treiber Bus 1", "Chordweave"]);
    expect(access.outputs.get("out-7")?.type).toBe("output");
  });

  it("sammelt Sendungen eines Durchlaufs in einem Aufruf, Zeitstempel in Host-Zeit", async () => {
    const { access, runs } = await setup();
    const out = access.outputs.get("out-7")!;
    out.send([0x90, 60, 100], 150);
    out.send([0x80, 60, 0], 250);
    out.send([0xb0, 123, 0]);
    expect(runs).toHaveLength(0);
    await flush();
    expect(runs).toEqual([
      [
        { op: "send", port: "out-7", at: 1150, data: [0x90, 60, 100] },
        { op: "send", port: "out-7", at: 1250, data: [0x80, 60, 0] },
        { op: "send", port: "out-7", at: 0, data: [0xb0, 123, 0] },
      ],
    ]);
  });

  it("Zeitstempel in der Vergangenheit = sofort", async () => {
    const { access, runs, setPerf } = await setup();
    setPerf(500);
    access.outputs.get("out-7")!.send([0x90, 60, 1], 499);
    await flush();
    expect(runs[0][0]).toMatchObject({ at: 0 });
  });

  it("clear() bleibt hinter vorherigen Sendungen und vor späteren", async () => {
    const { access, runs, holdRuns, releaseRun } = await setup();
    const out = access.outputs.get("chordweave-out") as MIDIOutput & { clear(): void };
    holdRuns();
    out.send([0x90, 60, 1], 300);
    out.clear();
    await flush();
    out.send([0x90, 62, 1], 300);
    await flush();
    // Der zweite Stapel wartet, bis Rust den ersten bestätigt hat.
    expect(runs).toHaveLength(1);
    expect(runs[0].map((o) => o.op)).toEqual(["send", "clear"]);
    releaseRun();
    await flush();
    expect(runs).toHaveLength(2);
    expect(runs[1]).toEqual([{ op: "send", port: "chordweave-out", at: 1300, data: [0x90, 62, 1] }]);
  });

  it("send() prüft die Daten sofort wie Web MIDI", async () => {
    const { access, runs } = await setup();
    const out = access.outputs.get("out-7")!;
    expect(() => out.send([0x90, 60])).toThrow(TypeError);
    expect(() => out.send([60, 100])).toThrow(TypeError);
    expect(() => out.send([0x90, 60, 128])).toThrow(TypeError);
    expect(() => out.send([0xf0, 1, 0xf7])).toThrow(TypeError);
    await flush();
    expect(runs).toHaveLength(0);
  });

  it("validateMidiData lässt mehrere Nachrichten und Echtzeit-Bytes durch", () => {
    expect(validateMidiData([0x90, 60, 1, 0xf8, 0xc0, 5, 0xf2, 0, 1])).toHaveLength(9);
  });

  it("liefert Eingangsnachrichten mit Zeitstempel in App-Zeit", async () => {
    const { access, emit } = await setup();
    const input = access.inputs.get("in-1")!;
    const seen: [number[], number][] = [];
    input.onmidimessage = (e) => seen.push([[...e.data!], e.timeStamp]);
    const listener = vi.fn();
    input.addEventListener("midimessage", listener);
    // Eine Paketliste = ein Ereignis mit mehreren Nachrichten.
    emit({ type: "messages", port: "in-1", items: [{ time: 1234.5, data: [0x90, 64, 90] }, { time: 1235, data: [0xf8] }] });
    emit({ type: "messages", port: "unbekannt", items: [{ time: 1300, data: [0xf8] }] });
    expect(seen).toEqual([[[0x90, 64, 90], 234.5], [[0xf8], 235]]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("meldet Ab- und Anstecken über statechange", async () => {
    const { access, emit } = await setup();
    const events: [string, string][] = [];
    access.addEventListener("statechange", (e) => {
      const port = (e as MIDIConnectionEvent).port!;
      events.push([port.id, port.state]);
    });
    const removed = access.inputs.get("in-1")!;
    emit({ type: "ports", ports: PORTS.filter((p) => p.id !== "in-1") });
    expect(events).toEqual([["in-1", "disconnected"]]);
    expect(removed.state).toBe("disconnected");
    expect(access.inputs.has("in-1")).toBe(false);
    emit({ type: "ports", ports: PORTS });
    expect(events).toEqual([
      ["in-1", "disconnected"],
      ["in-1", "connected"],
    ]);
    expect(access.inputs.get("in-1")!.state).toBe("connected");
  });

  it("verwirft Sendungen an einen abgesteckten Ausgang still", async () => {
    const { access, emit, runs } = await setup();
    const out = access.outputs.get("out-7")!;
    emit({ type: "ports", ports: PORTS.filter((p) => p.id !== "out-7") });
    out.send([0x90, 60, 1]);
    await flush();
    expect(runs).toHaveLength(0);
  });

  it("stellt Ereignisse aus der Startphase danach zu", async () => {
    const f = fakeTransport();
    const orig = f.transport.start;
    f.transport.start = async (onEvent) => {
      const r = await orig(onEvent);
      onEvent({ type: "ports", ports: PORTS.filter((p) => p.id !== "chordweave-in") });
      return r;
    };
    const { access } = await createMidiAccess(f.transport, { perfNow: f.perfNow, resyncMs: 0 });
    expect(access.inputs.has("chordweave-in")).toBe(false);
  });

  it("drain() schickt Ausstehendes sofort und wartet, bis Rust alles bestätigt hat (Beenden)", async () => {
    const { shim, access, runs, holdRuns, releaseRun } = await setup();
    holdRuns();
    const out = access.outputs.get("out-7")!;
    out.send([0x80, 60, 0]);
    let done = false;
    const draining = shim.drain().then(() => (done = true));
    await flush();
    expect(runs).toEqual([[{ op: "send", port: "out-7", at: 0, data: [0x80, 60, 0] }]]);
    expect(done).toBe(false);
    releaseRun();
    await draining;
    expect(done).toBe(true);
  });

  it("drainMidiShim() ohne Nachbildung bzw. vor der ersten Anfrage endet sofort", async () => {
    await expect(drainMidiShim()).resolves.toBeUndefined();
    const f = fakeTransport();
    installMidiShim(f.transport);
    await expect(drainMidiShim()).resolves.toBeUndefined();
  });

  it("höchstens ein Aufruf unterwegs; was inzwischen anfällt, geht danach gesammelt (kein Rückstau, A2)", async () => {
    vi.useFakeTimers();
    try {
      let inFlight = 0;
      let maxInFlight = 0;
      const runs: { at: number; ops: TransportOp[] }[] = [];
      const transport: MidiTransport = {
        start: async () => ({ ports: PORTS, now: 0 }),
        now: async () => performance.now(),
        // Rundlauf 3 ms
        run: (ops) => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          runs.push({ at: performance.now(), ops });
          return new Promise<void>((r) => setTimeout(() => (inFlight--, r()), 3));
        },
      };
      const { access } = await createMidiAccess(transport, { resyncMs: 0, perfNow: () => performance.now() });
      const out = access.outputs.get("out-7")!;
      // 200 Thru-Nachrichten im Abstand von 1 ms (z. B. Pitch-Bend), jede in einem eigenen Task.
      for (let i = 0; i < 200; i++) {
        out.send([0xe0, i & 0x7f, 64]);
        await vi.advanceTimersByTimeAsync(1);
      }
      const sentEnd = performance.now();
      await vi.advanceTimersByTimeAsync(20);
      expect(maxInFlight).toBe(1);
      // Reihenfolge erhalten, nichts verloren
      const all = runs.flatMap((r) => r.ops.map((o) => (o as { data: number[] }).data[1]));
      expect(all).toEqual(Array.from({ length: 200 }, (_, i) => i & 0x7f));
      // Der letzte Aufruf beginnt spätestens einen Rundlauf nach der letzten Sendung.
      expect(runs.at(-1)!.at - sentEnd).toBeLessThanOrEqual(3);
      expect(runs.length).toBeLessThan(80);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clear() bleibt beim Sammeln hinter vorherigen Sendungen", async () => {
    const { access, runs, holdRuns, releaseRun } = await setup();
    const out = access.outputs.get("chordweave-out") as MIDIOutput & { clear(): void };
    holdRuns();
    out.send([0x90, 1, 1], 300);
    await flush();
    out.send([0x90, 2, 1], 300);
    out.clear();
    await flush();
    out.send([0x90, 3, 1], 300);
    await flush();
    expect(runs).toHaveLength(1);
    releaseRun();
    await flush();
    expect(runs).toHaveLength(2);
    expect(runs[1].map((o) => (o.op === "send" ? `send ${o.data[1]}` : "clear"))).toEqual(["send 2", "clear", "send 3"]);
  });
});

describe("Uhrabgleich über Schranken", () => {
  /** WKWebView: performance.now() mit 1 ms Auflösung; Host-Zeit genau; wahrer Versatz 5000 ms. */
  function clocks(offset = 5000) {
    let real = 1000.3;
    let rtt = 0.4;
    let seed = 7;
    // mulberry32 (gleichmäßig, wiederholbar)
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const transport: MidiTransport = {
      start: async () => ({ ports: PORTS, now: real + offset }),
      now: async () => {
        real += rtt * rand();
        const host = real + offset;
        real += rtt * rand();
        return host;
      },
      run: async () => {},
    };
    return {
      transport,
      perfNow: () => Math.floor(real),
      advance: (ms: number) => (real += ms),
      setRtt: (v: number) => (rtt = v),
      setOffset: (v: number) => (offset = v),
    };
  }

  async function hostOf(shim: Awaited<ReturnType<typeof createMidiAccess>>, c: ReturnType<typeof clocks>) {
    const out = shim.access.outputs.get("out-7")!;
    const t = c.perfNow() + 100;
    // toHost über eine Sendung ablesen
    const ops: TransportOp[] = [];
    const run = c.transport.run;
    c.transport.run = async (o) => void ops.push(...o);
    out.send([0x90, 60, 1], t);
    await flush();
    await shim.drain();
    c.transport.run = run;
    return (ops[0] as { at: number }).at - t;
  }

  it("Versatz liegt nach einigen Abgleichen auf ±0,5 ms und springt danach nicht mehr", async () => {
    const c = clocks();
    const shim = await createMidiAccess(c.transport, { perfNow: c.perfNow, resyncMs: 0 });
    const seen: number[] = [];
    for (let k = 0; k < 30; k++) {
      c.advance(37.3 + k);
      await shim.sync();
      if (k >= 10) seen.push(await hostOf(shim, c));
    }
    for (const o of seen) expect(Math.abs(o - 5000)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThanOrEqual(0.5);
  });

  it("ein längerer Rundlauf verschlechtert den Wert nicht", async () => {
    const c = clocks();
    const shim = await createMidiAccess(c.transport, { perfNow: c.perfNow, resyncMs: 0 });
    for (let k = 0; k < 10; k++) {
      c.advance(13.1);
      await shim.sync();
    }
    const before = await hostOf(shim, c);
    c.setRtt(40);
    for (let k = 0; k < 5; k++) {
      c.advance(13.1);
      await shim.sync();
    }
    expect(Math.abs((await hostOf(shim, c)) - before)).toBeLessThanOrEqual(0.01);
  });

  it("Widerspruch > 2 ms (z. B. nach dem Ruhezustand): neu beginnen", async () => {
    const c = clocks();
    const shim = await createMidiAccess(c.transport, { perfNow: c.perfNow, resyncMs: 0 });
    for (let k = 0; k < 10; k++) {
      c.advance(13.1);
      await shim.sync();
    }
    c.setOffset(5050);
    c.advance(13.1);
    await shim.sync();
    expect(Math.abs((await hostOf(shim, c)) - 5050)).toBeLessThanOrEqual(1);
  });
});

describe("CoreMIDI nicht verfügbar", () => {
  it("Start schlägt fehl → NotSupportedError (App zeigt „MIDI nicht verfügbar“ statt „verweigert“)", async () => {
    const f = fakeTransport();
    f.transport.start = async () => {
      throw "MIDIClientCreate: -10844";
    };
    await expect(createMidiAccess(f.transport, { resyncMs: 0 })).rejects.toMatchObject({ name: "NotSupportedError" });
  });
});

describe("clear() nach Sofort-Nachrichten", () => {
  /**
   * Vertrag mit Rust (`Queue::clear_port`, dort getestet): `clear` verwirft nur Nachrichten mit Sollzeit nach jetzt;
   * ohne Zeitstempel Gesendetes (`at: 0`) ist wie im Browser schon unterwegs. Hier nachgebildet, um die Reihenfolge
   * der Nachbildung im Zusammenspiel mit MidiOutSink zu prüfen.
   */
  function rustQueue(runs: TransportOp[][], now: number) {
    let queue: { port: string; at: number; data: number[] }[] = [];
    for (const op of runs.flat()) {
      if (op.op === "send") queue.push({ port: op.port, at: op.at, data: op.data });
      else queue = queue.filter((m) => m.port !== op.port || m.at <= now);
    }
    return queue.map((m) => m.data);
  }

  it("Beenden mit gehaltenem Thru-Pedal: Pedal aus und Note-Off überstehen das clear() des allOff", async () => {
    const { MidiOutSink } = await import("../../midi/midiOut");
    const { access, runs, perfNow } = await setup();
    const m = new MidiOutSink();
    m.attach(access, () => {});
    m.select("chordweave-out");
    m.sendRaw([0x90, 60, 100]);
    m.sendRaw([0xb0, 64, 127]);
    await flush();
    runs.length = 0;
    // releaseForExit: Live- und Thru-Töne lösen, dann allOff (mit clear()).
    m.releaseLive();
    m.releaseRaw();
    m.allOff();
    await flush();
    const ops = runs.flat();
    const clearAt = ops.findIndex((o) => o.op === "clear");
    expect(clearAt).toBeGreaterThan(0);
    for (const o of ops.slice(0, clearAt)) expect(o).toMatchObject({ op: "send", at: 0 });
    const left = rustQueue([ops], perfNow() + 1000);
    expect(left).toContainEqual([0xb0, 64, 0]);
    expect(left).toContainEqual([0x80, 60, 0]);
  });
});
