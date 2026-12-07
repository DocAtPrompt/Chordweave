import { describe, expect, it } from "vitest";
import type { MidiMessage } from "./messages";
import { EchoGuard } from "./echo";
import { MidiIn } from "./midiIn";

function setup() {
  const got: [MidiMessage, string][] = [];
  const m = new MidiIn((msg, port) => got.push([msg, port]), () => {});
  return { m, got };
}

describe("MidiIn", () => {
  it("meldet gelesene Nachrichten mit Port und ignoriert Unbekanntes", () => {
    const { m, got } = setup();
    m.receive([0x90, 60, 100], "a");
    m.receive([0xfe], "a"); // Active Sensing
    m.receive([0xf8], "a"); // Clock wird gemeldet
    m.receive(null, "a");
    m.receive([0x90, 200, 1], "a");
    expect(got).toEqual([[{ type: "noteOn", channel: 1, note: 60, velocity: 100 }, "a"], [{ type: "clock" }, "a"]]);
  });

  it("filtert nach dem gewählten Eingang, ohne Wahl alle", () => {
    const { m, got } = setup();
    m.select("b");
    m.receive([0x90, 60, 100], "a");
    m.receive([0x90, 62, 100], "b");
    m.select(null);
    m.receive([0x90, 64, 100], "a");
    expect(got.map(([msg, p]) => [msg.type === "noteOn" && msg.note, p])).toEqual([[62, "b"], [64, "a"]]);
  });

  it("wirft nicht, wenn die Verarbeitung scheitert", () => {
    const m = new MidiIn(() => {
      throw new Error("x");
    }, () => {});
    const orig = console.error;
    console.error = () => {};
    expect(() => m.receive([0x90, 60, 100], "a")).not.toThrow();
    console.error = orig;
  });
});

/** Fake-Freigabe mit benannten Eingängen (nur, was MidiIn liest). */
function fakeAccess(inputs: { id: string; name: string }[]): MIDIAccess {
  const map = new Map(inputs.map((i) => [i.id, { ...i, state: "connected", onmidimessage: null }]));
  return { inputs: map, addEventListener: () => {} } as unknown as MIDIAccess;
}

describe("MidiIn: Portnamen", () => {
  it("meldet zu jeder Nachricht den Namen des Eingangs (unbekannte Ports: die ID)", () => {
    const got: string[] = [];
    const clock: string[] = [];
    const m = new MidiIn((_msg, _id, name) => got.push(name), () => {}, { onRealtime: (_msg, _id, _ts, name) => clock.push(name) });
    m.attach(fakeAccess([{ id: "x1", name: "MPK mini 3" }]));
    m.receive([0x90, 60, 100], "x1");
    m.receive([0xf8], "x1");
    m.receive([0x90, 60, 100], "sim");
    expect(got).toEqual(["MPK mini 3", "sim"]);
    expect(clock).toEqual(["MPK mini 3"]);
    expect(m.nameOf("x1")).toBe("MPK mini 3");
    expect(m.nameOf("weg")).toBeUndefined();
  });
});

describe("MidiIn: Clock-Nachrichten", () => {
  function setupClock(now = 1000) {
    const got: [MidiMessage, string][] = [];
    const clock: [MidiMessage, string, number][] = [];
    const m = new MidiIn((msg, port) => got.push([msg, port]), () => {}, {
      onRealtime: (msg, port, ts) => clock.push([msg, port, ts]),
      now: () => now,
      outputName: () => "IAC-Treiber Bus 1",
    });
    return { m, got, clock };
  }

  it("meldet Clock unabhängig vom gewählten Eingang, mit Zeitstempel bzw. jetzt", () => {
    const { m, got, clock } = setupClock();
    m.select("kb");
    m.receive([0xf8], "daw", 12.5);
    m.receive([0xfa], "daw");
    m.receive([0xf2, 0x10, 0x01], "daw", 13);
    m.receive([0x90, 60, 100], "daw");
    expect(clock).toEqual([
      [{ type: "clock" }, "daw", 12.5],
      [{ type: "start" }, "daw", 1000],
      [{ type: "songPosition", sixteenths: 144 }, "daw", 13],
    ]);
    expect(got).toEqual([]);
  });

  it("nimmt Clock auch vom Echo-Eingang an (die App sendet keine Clock) und ignoriert übrige Systemnachrichten", () => {
    const access = { inputs: new Map([["iac", { id: "iac", name: "IAC-Treiber Bus 1", state: "connected", onmidimessage: null }]]), addEventListener: () => {} } as unknown as MIDIAccess;
    const { m, got, clock } = setupClock();
    m.attach(access);
    m.receive([0xf8], "iac", 5);
    m.receive([0xfe], "iac", 6);
    m.receive([0xf0, 1, 2, 0xf7], "iac", 7);
    m.receive([0x90, 60, 100], "iac");
    expect(clock).toEqual([[{ type: "clock" }, "iac", 5]]);
    expect(got).toEqual([]);
  });
});

describe("MidiIn: Rückkopplung über einen IAC-Bus", () => {
  const PORTS = [
    { id: "kb", name: "KeyLab 61" },
    { id: "iac", name: "IAC-Treiber Bus 1" },
  ];

  /**
   * Simulierter Loopback: der Handler leitet jede Note per Thru an den Ausgang „IAC-Treiber Bus 1“ weiter, dessen
   * Bytes sofort am gleichnamigen Eingang „iac“ (bzw. an `loopPort`) wieder ankommen.
   */
  function loop(opts: { outputName: string | null; loopPort?: string; select?: string | null; echo?: boolean }) {
    let now = 1000;
    const guard = new EchoGuard();
    const got: [number, string][] = [];
    let depth = 0;
    const m: MidiIn = new MidiIn(
      (msg, port) => {
        if (msg.type !== "noteOn") return;
        got.push([msg.note, port]);
        if (++depth > 50) return; // Notbremse für den Test
        const bytes = [0x90, msg.note, msg.velocity];
        if (opts.echo !== false) guard.record(bytes, now);
        m.receive(bytes, opts.loopPort ?? "iac");
      },
      () => {},
      { outputName: () => opts.outputName, echo: opts.echo === false ? undefined : guard, now: () => now },
    );
    m.attach(fakeAccess([...PORTS, { id: "loop2", name: "Anderes Kabel" }]));
    if (opts.select !== undefined) m.select(opts.select);
    return { m, got, tick: (ms: number) => (now += ms) };
  }

  it("„Alle“ hört den Eingang mit dem Namen des Ausgangs nicht (kein Echo, keine Schleife)", () => {
    const { m, got } = loop({ outputName: "IAC-Treiber Bus 1", echo: false });
    m.receive([0x90, 60, 100], "kb");
    expect(got).toEqual([[60, "kb"]]);
    expect(m.isEchoPort("iac")).toBe(true);
    expect(m.isEchoPort("kb")).toBe(false);
  });

  it("Hardware-Eingang wird nie vom Echo-Schutz gefiltert (Mitspielen zur Wiedergabe auf demselben Kanal)", () => {
    let now = 1000;
    const guard = new EchoGuard();
    const got: string[] = [];
    const m = new MidiIn((msg) => got.push(msg.type), () => {}, {
      outputName: () => "IAC-Treiber Bus 1",
      echo: guard,
      now: () => now,
    });
    m.attach(fakeAccess(PORTS));
    guard.record([0x90, 60, 100], 1000); // Wiedergabe sendet dieselbe Note zur selben Zeit
    m.receive([0x90, 60, 100], "kb");
    guard.record([0x80, 60, 0], 1500);
    now = 1500;
    m.receive([0x80, 60, 0], "kb");
    m.select("kb");
    guard.record([0x90, 62, 100], 1500);
    m.receive([0x90, 62, 100], "kb");
    expect(got).toEqual(["noteOn", "noteOff", "noteOn"]);
  });

  it("ohne Echo-Schutz und ohne Port-Filter liefe die Schleife (Gegenprobe)", () => {
    const { m, got } = loop({ outputName: null, echo: false });
    m.receive([0x90, 60, 100], "kb");
    expect(got.length).toBeGreaterThan(50);
  });

  it("explizit gewählter Echo-Eingang wird gehört, eigene Nachrichten aber verworfen", () => {
    const { m, got, tick } = loop({ outputName: "IAC-Treiber Bus 1", select: "iac" });
    m.receive([0x90, 62, 90], "iac"); // z. B. aus der DAW
    expect(got).toEqual([[62, "iac"]]);
    tick(100);
    m.receive([0x90, 62, 90], "iac"); // später erneut gespielt: kein Echo
    expect(got).toEqual([[62, "iac"], [62, "iac"]]);
  });

  it("gewählter Echo-Eingang: Echo-Paar verworfen, Note-Off des Nutzers kommt an (kein hängender Ton)", () => {
    let now = 1000;
    const guard = new EchoGuard();
    const got: string[] = [];
    const m = new MidiIn((msg) => got.push(`${msg.type}:${"note" in msg ? msg.note : ""}`), () => {}, {
      outputName: () => "IAC-Treiber Bus 1",
      echo: guard,
      now: () => now,
    });
    m.attach(fakeAccess(PORTS));
    m.select("iac");
    guard.record([0x90, 60, 100], 1000);
    m.receive([0x90, 60, 100], "iac"); // Echo
    m.receive([0x90, 64, 100], "iac"); // aus der DAW
    guard.record([0x80, 60, 0], 1500);
    guard.record([0x80, 64, 0], 1500);
    now = 1500;
    m.receive([0x80, 60, 0], "iac"); // Echo
    m.receive([0x80, 64, 0], "iac"); // gleicht einem gesendeten, gehört aber zum Note-On aus der DAW
    expect(got).toEqual(["noteOn:64", "noteOff:64"]);
  });
});
