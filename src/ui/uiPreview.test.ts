import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeChord, type Chord } from "../theory";

// Vorhören aus der Oberfläche: pausiert vorher eine laufende Wiedergabe wie ❚❚ bzw. beendet eine Player-Vorschau –
// nicht bei Clock-Folge, nicht während Aufnahme und Export. Dienste und Clock als Attrappen, die ihre Aufrufe
// mitschreiben.
const h = vi.hoisted(() => ({
  calls: [] as string[],
  state: { playing: false, following: false, exporting: false, recording: false },
  templatePreview: { id: null as string | null },
  transportState: { paused: null as number | null },
  now: 0,
}));
vi.mock("../services.svelte", () => ({
  preview: async (c: Chord) => void h.calls.push(`preview ${c.root}`),
  previewNotes: async (n: number[], inOrder = false) => void h.calls.push(`previewNotes ${n.join(",")} ${inOrder}`),
  previewMelodyNote: (p: number) => void h.calls.push(`previewMelodyNote ${p}`),
  timelinePlaying: () => h.state.playing,
  pausePlayback: () => {
    h.calls.push("pausePlayback");
    h.state.playing = false;
    h.transportState.paused = 5;
  },
  transportState: h.transportState,
  togglePlay: () => {
    h.calls.push("togglePlay");
    h.state.playing = true;
    h.transportState.paused = null;
  },
  templatePreview: h.templatePreview,
  stopTemplatePreview: () => {
    h.calls.push("stopTemplatePreview");
    h.templatePreview.id = null;
  },
  exportBusy: () => h.state.exporting,
  recordingBusy: () => h.state.recording,
}));
vi.mock("../clockService.svelte", () => ({ clockFollowing: () => h.state.following }));

vi.spyOn(performance, "now").mockImplementation(() => h.now);

const { previewChord, previewGripNotes, previewMelodyPitch, previewOnSelect, resumeAfterPlace } = await import("./uiPreview");

const C = makeChord("C", "maj");

beforeEach(() => {
  h.calls.length = 0;
  Object.assign(h.state, { playing: false, following: false, exporting: false, recording: false });
  h.templatePreview.id = null;
  h.transportState.paused = null;
  h.now = 0;
});

describe("Vorhören aus der Oberfläche", () => {
  it("läuft die Timeline: erst pausieren, dann vorhören", async () => {
    h.state.playing = true;
    await previewChord(C);
    expect(h.calls).toEqual(["pausePlayback", "preview C"]);
  });

  it("steht die Timeline: nur vorhören (Pause-Position unberührt)", async () => {
    await previewChord(C);
    expect(h.calls).toEqual(["preview C"]);
  });

  it("Clock-Folge: keine Pause", async () => {
    h.state.playing = true;
    h.state.following = true;
    await previewChord(C);
    expect(h.calls).toEqual(["preview C"]);
  });

  it("Clock-Folge: eine Player-Vorschau endet trotzdem (die Timeline läuft weiter)", async () => {
    h.state.following = true;
    h.templatePreview.id = "vorlage";
    await previewChord(C);
    expect(h.calls).toEqual(["stopTemplatePreview", "preview C"]);
  });

  it("läuft eine Player-Vorschau: sie endet zuerst", async () => {
    h.templatePreview.id = "vorlage";
    await previewChord(C);
    expect(h.calls).toEqual(["stopTemplatePreview", "preview C"]);
  });

  it("während Aufnahme und Export: keine Pause (die Begleitung der Melodie-Aufnahme läuft weiter), Dienst sperrt selbst", async () => {
    h.state.playing = true;
    h.state.recording = true;
    await previewChord(C);
    previewMelodyPitch(72);
    h.state.recording = false;
    h.state.exporting = true;
    await previewGripNotes([40]);
    expect(h.calls).toEqual(["preview C", "previewMelodyNote 72", "previewNotes 40 false"]);
  });

  it("Griffbild und Melodienote pausieren ebenso", async () => {
    h.state.playing = true;
    await previewGripNotes([40, 47], true);
    h.state.playing = true;
    previewMelodyPitch(72);
    expect(h.calls).toEqual(["pausePlayback", "previewNotes 40,47 true", "pausePlayback", "previewMelodyNote 72"]);
  });

  it("Timeline-Klick während der Wiedergabe: kein Vorhören, keine Pause", () => {
    h.state.playing = true;
    previewOnSelect(C);
    expect(h.calls).toEqual([]);
  });

  it("Timeline-Klick während der Clock-Folge: kein Vorhören", () => {
    h.state.playing = true;
    h.state.following = true;
    previewOnSelect(C);
    expect(h.calls).toEqual([]);
  });

  it("Timeline-Klick ohne Wiedergabe: vorhören", () => {
    previewOnSelect(C);
    expect(h.calls).toEqual(["preview C"]);
  });
});

// Quelltexte der Oberfläche (ohne Tests und ohne uiPreview selbst)
const SOURCES = import.meta.glob<string>("./**/*.{svelte,ts}", { query: "?raw", import: "default", eager: true });
const uiSources = Object.entries(SOURCES).filter(([file]) => !file.endsWith(".test.ts") && !file.endsWith("/uiPreview.ts"));
const timeline = SOURCES["./Timeline.svelte"] ?? "";

describe("Oberflächen-Stellen hören nur über uiPreview vor", () => {
  it("kein UI-Modul importiert preview/previewNotes/previewMelodyNote aus den Diensten", () => {
    expect(uiSources.length).toBeGreaterThan(20);
    for (const [file, src] of uiSources) {
      expect(src, file).not.toMatch(/import\s*\{[^}]*\b(preview|previewNotes|previewMelodyNote)\b[^}]*\}\s*from\s*"\.\.\/services\.svelte"/);
    }
  });

  it("Timeline wählt über previewOnSelect", () => {
    expect(timeline).toContain("previewOnSelect(item.chord)");
  });
});

describe("Doppelklick zum Anhängen während der Wiedergabe", () => {
  it("hat der erste Klick pausiert, spielt die Folge nach dem Anhängen an der Pause-Position weiter", async () => {
    h.state.playing = true;
    await previewChord(C);
    h.now = 400;
    await resumeAfterPlace();
    expect(h.calls).toEqual(["pausePlayback", "preview C", "togglePlay"]);
  });

  it("ohne Pause durch das Vorhören: kein Start (Enter auf der Palette, stehende Folge)", async () => {
    await previewChord(C);
    await resumeAfterPlace();
    expect(h.calls).toEqual(["preview C"]);
  });

  it("nur einmal und nur kurz nach dem Vorhören", async () => {
    h.state.playing = true;
    await previewChord(C);
    h.now = 1500;
    await resumeAfterPlace();
    expect(h.calls).toEqual(["pausePlayback", "preview C"]);
    h.state.playing = true;
    await previewChord(C);
    h.now = 1600;
    await resumeAfterPlace();
    await resumeAfterPlace();
    expect(h.calls.filter((c) => c === "togglePlay")).toHaveLength(1);
  });

  it("hat der Nutzer inzwischen ■ gedrückt bzw. selbst gestartet: nichts", async () => {
    h.state.playing = true;
    await previewChord(C);
    h.transportState.paused = null; // ■
    await resumeAfterPlace();
    h.state.playing = true;
    await previewChord(C);
    h.state.playing = true; // ▶ dazwischen
    await resumeAfterPlace();
    expect(h.calls.filter((c) => c === "togglePlay")).toHaveLength(0);
  });

  it("Palette, Zirkel und Vorschläge rufen resumeAfterPlace nach dem Anhängen", () => {
    expect(SOURCES["./ncActions.ts"]).toContain("resumeAfterPlace()");
    expect(SOURCES["./Suggestions.svelte"]).toContain("resumeAfterPlace()");
  });
});
