import { beforeEach, describe, expect, it, vi } from "vitest";

// Player-Vorschauen und die Pause der Transportzeile: eine Vorschau pausiert die laufende Timeline an der Position bzw.
// lässt eine bestehende Pause stehen; ▶ setzt danach an der Pause-Position fort. Klang, Player und MIDI-Out als
// Attrappen (Muster `services.melody.test.ts`), der Player schreibt die Optionen jedes Laufs mit.
const h = vi.hoisted(() => ({
  player: null as null | { mock: { playing: boolean; position: number }; plays: { opts: Record<string, unknown> }[] },
}));

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
(globalThis as unknown as { window: unknown }).window = globalThis;

vi.mock("./audio/output", () => ({ OutputChain: class { input = {}; setLevel() {} }, PartBus: class { input = {}; setLevel() {} } }));
vi.mock("./audio/previewChannel", () => ({ PreviewChannel: class { stop() {} play() {} } }));
vi.mock("./audio/router", () => ({
  SinkRouter: class {
    name = "router";
    muted = false;
    noteOn() {}
    noteOff() {}
  },
}));
vi.mock("./audio/synth", () => ({ SynthSink: class {} }));
vi.mock("./audio/instruments", () => ({ FALLBACK_INSTRUMENT: "keys", createInstrument: async () => ({ dispose() {} }), instrumentInfo: () => ({ kind: "synth" }) }));
vi.mock("./transport/player.svelte", () => ({
  Player: class {
    playing = false;
    starting = false;
    position = 0;
    constructor() {
      h.player = { mock: this, plays: [] };
    }
    play(_events: unknown[], opts: Record<string, unknown>) {
      h.player!.plays.push({ opts });
      this.playing = true;
      return Promise.resolve();
    }
    stop() { this.playing = false; }
    silence() {}
  },
}));
vi.mock("./midi/midiOut", () => ({
  MidiOutSink: class {
    melodyChannel = 2;
    melody = { name: "midi.melody" };
    changeChannel() {}
    stopPreview() {}
    releaseRaw() {}
    releaseLive() {}
    allOff() {}
  },
}));
vi.mock("./export/wav", () => ({ renderWav: async () => new Blob() }));
vi.mock("./export/download", () => ({ downloadBlob: () => {} }));
vi.mock("./ui/toast.svelte", () => ({ showToast: () => {} }));

type Svc = typeof import("./services.svelte");
type Item = import("./store/progression").TimelineItem;

const M44: import("./meter").Meter = { num: 4, den: 4 };

async function load(): Promise<{ svc: Svc; items: Item[] }> {
  const svc = await import("./services.svelte");
  const { project } = await import("./store/project.svelte");
  const { makeChord } = await import("./theory");
  // vier Akkorde à 4 Beats: 3 und 5 liegen im Abspielbereich 0–16
  project.load({
    ...project.toData(),
    items: ["a", "b", "c", "d"].map((id) => ({ id, chord: makeChord("C", "maj"), beats: 4 })),
  });
  const items: Item[] = [
    { id: "v1", chord: makeChord("C", "maj"), beats: 4 },
    { id: "v2", chord: makeChord("C", "maj"), beats: 4 },
  ];
  return { svc, items };
}

function lastPlayOptions(): Record<string, unknown> {
  const plays = h.player!.plays;
  return plays[plays.length - 1].opts;
}

beforeEach(() => {
  vi.resetModules();
  h.player = null;
});

describe("Player-Vorschau und Pause", () => {
  it("läuft die Timeline, pausiert eine Player-Vorschau sie an der Position", async () => {
    const { svc, items } = await load();
    svc.playProject(0);
    h.player!.mock.position = 5;
    expect(svc.timelinePlaying()).toBe(true);
    svc.playItems("vorlage", items, M44);
    expect(svc.transportState.paused).toBe(5);
    expect(svc.templatePreview.id).toBe("vorlage");
  });

  it("eine bestehende Pause bleibt bei einer Player-Vorschau erhalten", async () => {
    const { svc, items } = await load();
    svc.transportState.paused = 3;
    expect(h.player!.mock.playing).toBe(false);
    svc.playItems("vorlage", items, M44);
    expect(svc.transportState.paused).toBe(3);
  });

  it("▶ nach der Vorschau setzt an der Pause-Position fort", async () => {
    const { svc, items } = await load();
    svc.transportState.paused = 3;
    svc.playItems("vorlage", items, M44);
    svc.togglePlay();
    // der Lauf beginnt im Abspielbereich 0–16 mit Versatz 3 (= Pause-Position), die Vorschau ist beendet
    expect(lastPlayOptions()).toMatchObject({ start: 0, end: 16, offset: 3 });
    expect(svc.templatePreview.id).toBeNull();
    expect(svc.transportState.paused).toBeNull();
  });
});

describe("Player-Vorschau: Stop, Bereich, Start", () => {
  it("■ während einer Vorschau beendet sie und verwirft die Pause-Position", async () => {
    const { svc, items } = await load();
    svc.transportState.paused = 3;
    svc.playItems("vorlage", items, M44);
    expect(svc.transportState.paused).toBe(3);
    svc.stopPlayback();
    expect(svc.transportState.paused).toBeNull();
    expect(svc.templatePreview.id).toBeNull();
    expect(h.player!.mock.playing).toBe(false);
  });

  it("Pause-Position außerhalb des Abspielbereichs: ▶ nach der Vorschau beginnt am Bereichsanfang", async () => {
    const { svc, items } = await load();
    svc.transportState.paused = 20;
    svc.playItems("vorlage", items, M44);
    svc.togglePlay();
    expect(lastPlayOptions()).toMatchObject({ start: 0, end: 16, offset: 0 });
  });

  it("Vorschau, während die Timeline noch startet: Pause-Position = Startposition", async () => {
    const { svc, items } = await load();
    svc.playProject(6);
    h.player!.mock.playing = false;
    (h.player!.mock as unknown as { starting: boolean }).starting = true;
    expect(svc.timelinePlaying()).toBe(true);
    svc.playItems("vorlage", items, M44);
    expect(svc.transportState.paused).toBe(6);
  });
});

describe("Player-Vorschau bei Clock-Folge", () => {
  it("keine Pause-Position: die DAW bestimmt den Lauf", async () => {
    const { svc, items } = await load();
    svc.setClockFollowingHook(() => true);
    svc.playProject(0);
    h.player!.mock.position = 5;
    svc.playItems("vorlage", items, M44);
    expect(svc.transportState.paused).toBeNull();
    expect(svc.templatePreview.id).toBe("vorlage");
    // auch eine bestehende Pause entfällt
    svc.transportState.paused = 3;
    svc.playItems("vorlage2", items, M44);
    expect(svc.transportState.paused).toBeNull();
  });

  it("der clockService meldet die Clock-Folge an die Dienste (kein Import-Zyklus)", async () => {
    const src = (await import("./clockService.svelte.ts?raw")).default;
    expect(src).toContain("setClockFollowingHook(clockFollowing);");
    const svcSrc = (await import("./services.svelte.ts?raw")).default;
    expect(svcSrc).not.toMatch(/from\s*"\.\/clockService\.svelte"/);
  });
});
