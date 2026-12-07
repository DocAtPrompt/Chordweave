import { describe, expect, it, vi } from "vitest";

// Beenden der Desktop-App (A1): alles, was klingt, wird vor dem Beenden gelöst. Klang, Player und MIDI-Out als
// Attrappen, die ihre Aufrufe mitschreiben.
const h = vi.hoisted(() => ({ calls: [] as string[] }));

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
(globalThis as unknown as { window: unknown }).window = globalThis;

vi.mock("./audio/output", () => ({ OutputChain: class { input = {}; }, PartBus: class { input = {}; setLevel() {} } }));
vi.mock("./audio/previewChannel", () => ({ PreviewChannel: class { stop() { h.calls.push("preview.stop"); } } }));
vi.mock("./audio/router", () => ({ SinkRouter: class {} }));
vi.mock("./audio/synth", () => ({ SynthSink: class {} }));
vi.mock("./audio/instruments", () => ({ FALLBACK_INSTRUMENT: "keys", createInstrument: async () => ({}), instrumentInfo: () => ({ kind: "synth" }) }));
vi.mock("./transport/player.svelte", () => ({
  Player: class {
    playing = true;
    starting = false;
    stop() { h.calls.push("player.stop"); this.playing = false; }
  },
}));
vi.mock("./midi/midiOut", () => ({
  MidiOutSink: class {
    releaseLive() { h.calls.push("midi.releaseLive"); }
    releaseRaw() { h.calls.push("midi.releaseRaw"); }
    allOff() { h.calls.push("midi.allOff"); }
  },
}));
vi.mock("./export/wav", () => ({ renderWav: async () => new Blob() }));
vi.mock("./ui/toast.svelte", () => ({ showToast: () => {} }));

describe("Vor dem Beenden (A1)", () => {
  it("löst Trigger/Pattern-Schalter, stoppt Wiedergabe und Vorhören, löst Live- und Thru-Töne, dann allOff", async () => {
    const svc = await import("./services.svelte");
    svc.setBeforeRenderHook(() => h.calls.push("triggers"));
    svc.releaseForExit();
    expect(h.calls).toEqual([
      "triggers", "player.stop", "preview.stop", "midi.releaseLive", "midi.releaseRaw", "midi.allOff",
    ]);
  });

  it("ein Fehler beim Lösen der Trigger verhindert das übrige Lösen nicht", async () => {
    const svc = await import("./services.svelte");
    h.calls.length = 0;
    svc.setBeforeRenderHook(() => {
      throw new Error("Trigger");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    svc.releaseForExit();
    expect(h.calls).toContain("midi.allOff");
  });
});
