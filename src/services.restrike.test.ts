import { beforeEach, describe, expect, it, vi } from "vitest";

// Neu-Anschlag gehaltener Töne nach dem Stopp der Wiedergabe. Der Player löst beim Halt alle Töne (allOff zur
// Kontextzeit, also im Lookahead) und ruft afterAllOff: Mithören und Live-Akkorde werden bei Tone.now() + 0,01 neu
// angeschlagen. Ein Loslassen danach sendet das Note-Off sonst bei Tone.immediate() – vor dem Anschlag; der Ton hinge.
// Attrappen: Tone.now() = 1,1, Tone.immediate() = 1,0 (Lookahead 0,1 s).
const h = vi.hoisted(() => ({ sound: [] as string[], routers: 0, hooks: null as null | { afterAllOff?: () => void } }));

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
(globalThis as unknown as { window: unknown }).window = globalThis;

vi.mock("tone", async (orig) => ({ ...(await orig<typeof import("tone")>()), now: () => 1.1, immediate: () => 1.0 }));
vi.mock("./audio/output", () => ({ OutputChain: class { input = {}; setLevel() {} }, PartBus: class { input = {}; setLevel() {} } }));
vi.mock("./audio/previewChannel", () => ({ PreviewChannel: class { stop() {} play() {} } }));
vi.mock("./audio/router", () => ({
  SinkRouter: class {
    name = "router";
    muted = false;
    // 1 = Akkordklang, 2 = Melodieklang (Reihenfolge der Erzeugung in services)
    private readonly n = ++h.routers;
    noteOn(m: number, _v: number, t: number) { h.sound.push(`${this.n} an ${m} @${t.toFixed(3)}`); }
    noteOff(m: number, t: number) { h.sound.push(`${this.n} los ${m} @${t.toFixed(3)}`); }
    allOff() { h.sound.push(`${this.n} allOff`); }
  },
}));
vi.mock("./audio/synth", () => ({ SynthSink: class {} }));
vi.mock("./audio/instruments", () => ({ FALLBACK_INSTRUMENT: "keys", createInstrument: async () => ({ dispose() {} }), instrumentInfo: () => ({ kind: "synth" }) }));
vi.mock("./transport/player.svelte", () => ({
  Player: class {
    playing = false;
    starting = false;
    constructor(_s: unknown, hooks: { afterAllOff?: () => void }) { h.hooks = hooks; }
    // wie Player.halt: allOff der Sinks, danach afterAllOff
    stop() { h.sound.push("stopp"); h.hooks?.afterAllOff?.(); }
    silence() {}
  },
}));
vi.mock("./midi/midiOut", () => ({
  MidiOutSink: class {
    melodyChannel = 2;
    melody = {};
    changeChannel() {}
    stopPreview() {}
    releaseRaw() {}
    releaseLive() {}
    liveOn(m: number) { h.sound.push(`midi an ${m}`); }
    liveOff(m: number) { h.sound.push(`midi los ${m}`); }
    allOff() {}
  },
}));
vi.mock("./ui/toast.svelte", () => ({ showToast: () => {} }));

const svc = await import("./services.svelte");

beforeEach(() => {
  svc.monitorMelodyOff();
  svc.liveNotesOff([60, 64]);
  h.sound.length = 0;
});

describe("Mithören: Loslassen nach einem Neu-Anschlag", () => {
  it("ohne Neu-Anschlag: Note-Off beim Loslassen (in der Attrappe gleiche Audiozeit → knapp hinter dem Anschlag)", () => {
    svc.monitorMelodyOn(72, 100);
    svc.monitorMelodyOff();
    expect(h.sound).toEqual(["2 an 72 @1.000", "2 los 72 @1.001"]);
  });

  it("Ende der Aufnahme bei gehaltener Taste (Stopp, dann Mithören aus): Note-Off hinter dem Neu-Anschlag", () => {
    svc.monitorMelodyOn(72, 100);
    h.sound.length = 0;
    svc.player.stop();
    svc.monitorMelodyOff();
    expect(h.sound).toEqual(["stopp", "2 an 72 @1.110", "2 los 72 @1.111"]);
  });

  it("Begleitung endet, nächster Ton legato < 110 ms: der vorige endet hinter seinem Neu-Anschlag, der neue sofort", () => {
    svc.monitorMelodyOn(72, 100);
    h.sound.length = 0;
    svc.player.stop();
    svc.monitorMelodyOn(74, 100);
    svc.monitorMelodyOff();
    expect(h.sound).toEqual(["stopp", "2 an 72 @1.110", "2 los 72 @1.111", "2 an 74 @1.000", "2 los 74 @1.001"]);
  });

  it("Schritt-Eingabe: Loslassen derselben Tonhöhe nach dem Neustart der Wiedergabe", () => {
    svc.monitorMelodyOn(67, 90);
    svc.player.stop();
    h.sound.length = 0;
    svc.monitorMelodyOff(67);
    expect(h.sound).toEqual(["2 los 67 @1.111"]);
  });
});

describe("Live-Akkorde: Loslassen nach einem Neu-Anschlag (dasselbe Zeitfenster)", () => {
  it("Stopp bei gehaltenem Akkord, Loslassen < 110 ms danach: Note-Off hinter dem Neu-Anschlag", () => {
    svc.liveNotesOn([60, 64]);
    h.sound.length = 0;
    svc.player.stop();
    svc.liveNotesOff([60, 64]);
    expect(h.sound).toEqual(["stopp", "1 an 60 @1.110", "1 an 64 @1.110", "midi los 60", "midi los 64", "1 los 60 @1.111", "1 los 64 @1.111"]);
  });

  it("ohne Neu-Anschlag: Note-Off beim Loslassen (in der Attrappe gleiche Audiozeit → knapp hinter dem Anschlag)", () => {
    svc.liveNotesOn([60]);
    h.sound.length = 0;
    svc.liveNotesOff([60]);
    expect(h.sound).toEqual(["midi los 60", "1 los 60 @1.001"]);
  });
});
