import { Midi } from "@tonejs/midi";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Melodie in den Diensten: Wiedergabe-Ereignisse und Teile des Players, Stumm-Schalter, MIDI-Kanal, MIDI-Export und
// WAV-Optionen. Klang, Player und MIDI-Out als Attrappen, die ihre Aufrufe mitschreiben.
const h = vi.hoisted(() => ({
  player: null as null | { sinks: unknown[]; melodySinks: unknown[]; muted: (p: string) => boolean; plays: unknown[][]; silenced: string[] },
  midi: [] as string[],
  wav: [] as Record<string, unknown>[],
  routers: 0,
  sound: [] as string[],
}));

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
(globalThis as unknown as { window: unknown }).window = globalThis;

vi.mock("./audio/output", () => ({ OutputChain: class { input = {}; setLevel() {} }, PartBus: class { input = {}; setLevel() {} } }));
vi.mock("./audio/previewChannel", () => ({ PreviewChannel: class { stop() {} play() {} } }));
vi.mock("./audio/router", () => ({
  SinkRouter: class {
    name = "router";
    muted = false;
    // 1 = Akkordklang, 2 = Melodieklang (Reihenfolge der Erzeugung in services)
    private readonly n = ++h.routers;
    noteOn(m: number, v: number) { h.sound.push(`${this.n} on ${m} ${v.toFixed(2)}`); }
    noteOff(m: number) { h.sound.push(`${this.n} off ${m}`); }
  },
}));
vi.mock("./audio/synth", () => ({ SynthSink: class {} }));
vi.mock("./audio/instruments", () => ({ FALLBACK_INSTRUMENT: "keys", createInstrument: async () => ({ dispose() {} }), instrumentInfo: () => ({ kind: "synth" }) }));
vi.mock("./transport/player.svelte", () => ({
  Player: class {
    playing = false;
    starting = false;
    constructor(sinks: unknown[], _hooks: unknown, melodySinks: unknown[], muted: (p: string) => boolean) {
      h.player = { sinks, melodySinks, muted, plays: [], silenced: [] };
    }
    play(events: unknown[]) {
      h.player!.plays.push(events);
      this.playing = true;
      return Promise.resolve();
    }
    stop() { this.playing = false; }
    silence(part: string) { h.player!.silenced.push(part); }
  },
}));
vi.mock("./midi/midiOut", () => ({
  MidiOutSink: class {
    melodyChannel = 2;
    melody = { name: "midi.melody" };
    changeChannel(part: string, ch: number) { h.midi.push(`changeChannel ${part} ${ch}`); }
    stopPreview() { h.midi.push("stopPreview"); }
    releaseRaw() { h.midi.push("releaseRaw"); }
    releaseLive() {}
    allOff() {}
  },
}));
vi.mock("./export/wav", () => ({ renderWav: async (o: Record<string, unknown>) => { h.wav.push(o); return new Blob(); } }));
vi.mock("./export/download", () => ({ downloadBlob: () => {} }));
vi.mock("./ui/toast.svelte", () => ({ showToast: () => {} }));

type Svc = typeof import("./services.svelte");
type Store = typeof import("./store/project.svelte");

async function load(): Promise<{ svc: Svc; project: Store["project"] }> {
  const svc = await import("./services.svelte");
  const { project } = await import("./store/project.svelte");
  const { makeChord } = await import("./theory");
  project.load({
    ...project.toData(),
    items: [
      { id: "a", chord: makeChord("C", "maj"), beats: 4, melody: [{ at: 0, beats: 1, pitch: 72, velocity: 100 }, { at: 1, beats: 3, pitch: 74, velocity: 80 }] },
      { id: "b", chord: null, beats: 4, melody: [{ at: 0, beats: 2, pitch: 76, velocity: 90 }] },
    ],
  });
  return { svc, project };
}

beforeEach(() => {
  vi.resetModules();
  h.routers = 0;
  h.sound.length = 0;
  h.player = null;
  h.midi.length = 0;
  h.wav.length = 0;
});

describe("Wiedergabe mit Melodie", () => {
  it("die Timeline spielt Akkorde und Melodie; Melodie über eigene Ausgänge (Melodieklang, MIDI-Melodie-Kanal)", async () => {
    const { svc } = await load();
    expect(h.player!.melodySinks).toHaveLength(2);
    expect((h.player!.melodySinks[1] as { name: string }).name).toBe("midi.melody");
    svc.playProject();
    const events = h.player!.plays[0] as { part?: string; midi: number; time: number }[];
    expect(events.filter((e) => e.part === "melody").map((e) => [e.midi, e.time])).toEqual([[72, 0], [74, 1], [76, 4]]);
    expect(events.some((e) => e.part !== "melody")).toBe(true);
    // Ohne Melodie: dieselben Akkord-Ereignisse wie projectEvents (Mess-Hilfe, MIDI-Export unverändert)
    expect(events.filter((e) => e.part !== "melody")).toEqual(svc.projectEvents());
  });

  it("Stumm-Schalter: wirken auf die Timeline-Wiedergabe, beenden laufende Töne des Teils, nicht in Player-Vorschauen", async () => {
    const { svc, project } = await load();
    svc.playProject();
    svc.setMelodyMuted(true);
    expect(project.melodyMuted).toBe(true);
    expect(h.player!.muted("melody")).toBe(true);
    expect(h.player!.muted("chords")).toBe(false);
    expect(h.player!.silenced).toEqual(["melody"]);
    svc.setChordsMuted(true);
    expect(h.player!.silenced).toEqual(["melody", "chords"]);
    svc.templatePreview.id = "vorschau";
    expect(h.player!.muted("chords")).toBe(false);
  });

  it("Vorschauen, die einen Bereich mit Melodie ersetzen bzw. füllen, spielen diese Melodie mit", async () => {
    const { svc } = await load();
    const { makeChord } = await import("./theory");
    // Vorlage auf dem N.C. b (Einfügestelle wie insertPlace): die Note des N.C. klingt in der Vorschau
    svc.playChords("vorlage", [makeChord("F", "maj")], [4], undefined, 0, { num: 4, den: 4 }, undefined, { at: 1, remove: 1, key: null });
    const ev = h.player!.plays[0] as { part?: string; midi: number; time: number }[];
    expect(ev.filter((e) => e.part === "melody").map((e) => e.midi)).toEqual([76]);
    // Anhängen: die neuen Akkorde haben keine Melodie
    svc.playChords("anhang", [makeChord("F", "maj")], [4], undefined, 0, { num: 4, den: 4 }, undefined, { at: 2, key: null });
    expect((h.player!.plays[1] as { part?: string }[]).some((e) => e.part === "melody")).toBe(false);
  });

  it("Melodieklang: kommt während des Ladens ein Export dazwischen, gilt wieder der spielende Klang", async () => {
    const { svc, project } = await load();
    const was = svc.melodySound.active;
    const pending = svc.selectMelodySound("organ");
    expect(project.melodySoundId).toBe("organ");
    svc.exportState.rendering = true;
    expect(await pending).toBe("busy");
    svc.exportState.rendering = false;
    expect(svc.melodySound.active).toBe(was);
    expect(project.melodySoundId).toBe(was);
    expect(svc.melodySound.loading).toBeNull();
  });

  it("MIDI-Kanal je Teil: nur die Töne dieses Teils enden, Thru gelöst", async () => {
    const { svc } = await load();
    svc.setMelodyChannel(5);
    expect(svc.midiState.melodyChannel).toBe(5);
    expect(h.midi).toEqual(["changeChannel melody 5", "releaseRaw"]);
    h.midi.length = 0;
    svc.setMidiChannel(3);
    expect(svc.midiState.channel).toBe(3);
    expect(h.midi).toEqual(["changeChannel chords 3", "releaseRaw"]);
  });
});

describe("Ausgaben mit Melodie", () => {
  it("MIDI-Export: Spur „Melodie“ auf dem Melodie-Kanal, ohne Rücksicht auf die Stumm-Schalter", async () => {
    const { svc } = await load();
    svc.setMelodyChannel(3);
    svc.setMelodyMuted(true);
    for (const mode of ["pattern", "block"] as const) {
      const m = new Midi(svc.midiExport(mode, "all").bytes);
      const mel = m.tracks.find((t) => t.notes.some((n) => n.midi === 76))!;
      expect(mel.channel).toBe(2);
      expect(mel.notes.map((n) => n.midi)).toEqual([72, 74, 76]);
    }
  });

  it("WAV: Melodie mit Klang und Lautstärke; Stumm-Schalter wie in der Wiedergabe", async () => {
    const { svc, project } = await load();
    svc.setMelodyVolume(0.8);
    await svc.downloadWav({ range: "all", repeats: 1, tailSeconds: 0, bitDepth: 16 });
    const first = h.wav[0] as { events: unknown[]; melody: { events: unknown[]; soundId: string; level: number } };
    expect(first.melody.events).toHaveLength(3);
    expect(first.melody.level).toBe(0.8);
    expect(first.melody.soundId).toBe("lead");
    expect(first.events.length).toBeGreaterThan(0);
    svc.setMelodyMuted(true);
    svc.setChordsMuted(true);
    await svc.downloadWav({ range: "all", repeats: 1, tailSeconds: 0, bitDepth: 16 });
    expect(h.wav[1].melody).toBeUndefined();
    expect(h.wav[1].events).toEqual([]);
    expect(project.melodyVolume).toBe(0.8);
  });
});

describe("Mithören der Melodie-Eingabe", () => {
  it("einstimmig im Melodieklang: ein neuer Ton beendet den vorigen, Loslassen nur den klingenden, nichts auf MIDI-Out", async () => {
    const { svc } = await load();
    svc.monitorMelodyOn(60, 127);
    svc.monitorMelodyOn(64, 64);
    svc.monitorMelodyOff(60); // schon beendet: ohne Wirkung
    svc.monitorMelodyOff(64);
    svc.monitorMelodyOff();
    expect(h.sound).toEqual(["2 on 60 1.00", "2 off 60", "2 on 64 0.50", "2 off 64"]);
    expect(h.midi).toEqual([]);
  });

  it("während des Exports kein Anschlag", async () => {
    const { svc } = await load();
    svc.exportState.rendering = true;
    svc.monitorMelodyOn(60, 100);
    expect(h.sound).toEqual([]);
  });
});
