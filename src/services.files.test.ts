import { beforeEach, describe, expect, it, vi } from "vitest";

// Dateizustand der Dienste (Neu/Öffnen/Speichern, Autosave, Wiederherstellen) ohne Browser: Klang, Player und MIDI
// als Attrappen, localStorage als Map. Jeder Test lädt die Module frisch (vi.resetModules), damit der Store neu ist.
// Hinweis: Im Test (Node) laufen keine $effect – „ungesichert“ wird deshalb direkt gesetzt (markUnsaved), der
// Autosave-Merker ist in persistence/autosave.test.ts geprüft.
const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  answers: [] as ((v: boolean) => void)[],
  asked: 0,
  /** Klang lädt nie fertig (z. B. langsame Samples). */
  soundHangs: false,
}));

(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => h.store.get(k) ?? null,
  setItem: (k: string, v: string) => void h.store.set(k, v),
  removeItem: (k: string) => void h.store.delete(k),
};
(globalThis as unknown as { window: unknown }).window = globalThis;
(globalThis as unknown as { addEventListener: unknown }).addEventListener = () => {};
(globalThis as unknown as { removeEventListener: unknown }).removeEventListener = () => {};

vi.mock("./platform/ask", () => ({
  ask: () => {
    h.asked++;
    return new Promise<boolean>((r) => h.answers.push(r));
  },
}));
vi.mock("./audio/output", () => ({ OutputChain: class { input = {}; setLevel() {} }, PartBus: class { input = {}; setLevel() {} } }));
vi.mock("./audio/previewChannel", () => ({ PreviewChannel: class { stop() {} play() {} } }));
vi.mock("./audio/router", () => ({ SinkRouter: class {} }));
vi.mock("./audio/synth", () => ({ SynthSink: class {} }));
vi.mock("./audio/instruments", () => ({
  FALLBACK_INSTRUMENT: "keys",
  createInstrument: () => (h.soundHangs ? new Promise(() => {}) : Promise.resolve({ dispose() {} })),
  instrumentInfo: () => ({ kind: "synth" }),
}));
vi.mock("./transport/player.svelte", () => ({ Player: class { playing = false; starting = false; stop() {} } }));
vi.mock("./midi/midiOut", () => ({ MidiOutSink: class {} }));
vi.mock("./export/wav", () => ({ renderWav: async () => new Blob() }));
vi.mock("./ui/toast.svelte", () => ({ showToast: () => {} }));

type Svc = typeof import("./services.svelte");
type Fa = typeof import("./persistence/fileAccess");
type Pf = typeof import("./persistence/projectFile");
type Store = typeof import("./store/project.svelte");

async function load(): Promise<{ svc: Svc; fa: Fa; pf: Pf; project: Store["project"] }> {
  const fa = await import("./persistence/fileAccess");
  const pf = await import("./persistence/projectFile");
  const svc = await import("./services.svelte");
  const { project } = await import("./store/project.svelte");
  return { svc, fa, pf, project };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const ref = (path: string) => ({ path, name: path.split("/").pop()! });

beforeEach(() => {
  vi.resetModules();
  h.store.clear();
  h.answers.length = 0;
  h.asked = 0;
  h.soundHangs = false;
});

describe("Dateivorgang läuft", () => {
  it("während „Speichern unter …“ lädt Öffnen kein anderes Projekt; das Ziel gehört zum gespeicherten Stand", async () => {
    const { svc, fa, pf, project } = await load();
    let finishSave!: (path: string) => void;
    const writes: string[] = [];
    fa.setProjectFileBackend({
      open: async () => null,
      save: (text, _name, handle) => {
        if (handle && "path" in handle) {
          writes.push(`${handle.path} <- ${JSON.parse(text).name}`);
          return Promise.resolve({ name: handle.name, handle });
        }
        return new Promise((r) => {
          finishSave = (path) => {
            writes.push(`${path} <- ${JSON.parse(text).name}`);
            r({ name: path, handle: ref(path) });
          };
        });
      },
    });
    project.name = "A-Projekt";
    const saving = svc.saveProject(true);
    await tick();
    expect(svc.fileState.busy).toBe(true);
    const other = { ...project.toData(), name: "B-Projekt" };
    let picked = false;
    await svc.openProject(async () => {
      picked = true;
      return { text: pf.serializeProject(other), name: "B.chordweave", handle: ref("/x/B.chordweave") };
    });
    expect(picked).toBe(false);
    expect(project.name).toBe("A-Projekt");
    finishSave("/x/A.chordweave");
    await saving;
    expect(svc.fileState.busy).toBe(false);
    expect(svc.currentFile()).toEqual(ref("/x/A.chordweave"));
    await svc.saveProject(false);
    expect(writes).toEqual(["/x/A.chordweave <- A-Projekt", "/x/A.chordweave <- A-Projekt"]);
  });

  it("während der Rückfrage „Änderungen verwerfen?“ sind Speichern, Neu und Öffnen wirkungslos", async () => {
    const { svc, fa, project } = await load();
    const saves: string[] = [];
    fa.setProjectFileBackend({
      open: async () => null,
      save: async (text) => (saves.push(text), { name: "x", handle: ref("/x/x.chordweave") }),
    });
    svc.initPersistence();
    project.name = "Geändert";
    svc.markUnsaved(svc.fileGeneration());
    expect(svc.fileState.dirty).toBe(true);
    const opening = svc.openProject(async () => null);
    await tick();
    expect(h.asked).toBe(1);
    expect(svc.fileState.busy).toBe(true);
    await svc.saveProject(false);
    await svc.newProject();
    expect(saves).toEqual([]);
    expect(h.asked).toBe(1);
    expect(project.name).toBe("Geändert");
    h.answers[0](false);
    await opening;
    expect(svc.fileState.busy).toBe(false);
  });

  it("Neu bzw. Laden während eines Speicherns übernimmt dessen Ziel nicht (Generation)", async () => {
    const { svc, fa, pf, project } = await load();
    h.store.set("chord-progressions:autosave", pf.serializeProject(project.toData()));
    let finishSave!: () => void;
    fa.setProjectFileBackend({
      open: async () => null,
      save: () => new Promise((r) => (finishSave = () => r({ name: "A", handle: ref("/x/A.chordweave") }))),
    });
    project.name = "A";
    const saving = svc.saveProject(true);
    await tick();
    // Laden am Dateivorgang vorbei (Autosave-Wiederherstellung) erhöht die Generation.
    svc.initPersistence();
    finishSave();
    await saving;
    expect(svc.currentFile()).toBeNull();
  });
});

describe("Autosave merkt „ungesichert“", () => {
  it("nie gespeichertes Projekt bleibt nach dem Neustart ungesichert; Öffnen fragt nach", async () => {
    const { pf, project: p0 } = await load();
    const data = { ...p0.toData(), name: "Ungespeicherte Idee" };
    h.store.set("chord-progressions:autosave", pf.serializeProject(data));
    h.store.set("chord-progressions:autosave-dirty", "1");
    vi.resetModules();
    const { svc, project } = await load();
    svc.initPersistence();
    await tick();
    expect(project.name).toBe("Ungespeicherte Idee");
    expect(svc.fileState.dirty).toBe(true);
    const opening = svc.openProject(async () => null);
    await tick();
    expect(h.asked).toBe(1);
    h.answers[0](false);
    await opening;
  });

  it("ohne Merker (älterer Autosave) gilt der Stand als gesichert", async () => {
    const { pf, project: p0 } = await load();
    h.store.set("chord-progressions:autosave", pf.serializeProject({ ...p0.toData(), name: "Alt" }));
    vi.resetModules();
    const { svc } = await load();
    svc.initPersistence();
    await tick();
    expect(svc.fileState.dirty).toBe(false);
  });
});

describe("Öffnen prüft Sperren nach der Dateiwahl", () => {
  it("Aufnahme beginnt während des Öffnen-Dialogs → nichts wird geladen", async () => {
    const { svc, pf, project } = await load();
    const before = project.name;
    await svc.openProject(async () => {
      svc.inputLock.recording = true;
      return { text: pf.serializeProject({ ...project.toData(), name: "Mitten in der Aufnahme" }), name: "x", handle: null };
    });
    expect(project.name).toBe(before);
    svc.inputLock.recording = false;
  });
});

describe("Wiederherstellen der Datei", () => {
  it("vergleicht mit dem normalisierten Stand (Datei mit D♯-Dur gilt nach dem Laden als gesichert)", async () => {
    const { pf, project: p0 } = await load();
    const raw = { ...p0.toData(), name: "Normalisiert", key: { tonic: "D#", scale: "major" } };
    const fileText = pf.serializeProject(raw);
    // Der Autosave enthält den Stand nach project.load (normalisiert: E♭-Dur).
    p0.load(raw);
    h.store.set("chord-progressions:autosave", pf.serializeProject(p0.toData()));
    vi.resetModules();
    const { svc } = await load();
    svc.initPersistence();
    await tick();
    expect(svc.restoreFile(ref("/x/N.chordweave"), fileText, svc.fileGeneration())).toBe(true);
    await tick();
    expect(svc.fileState.dirty).toBe(false);
    expect(svc.currentFile()).toEqual(ref("/x/N.chordweave"));
  });

  it("verknüpft nicht, wenn inzwischen ein anderes Projekt geladen wurde", async () => {
    const { svc, pf, project } = await load();
    svc.initPersistence();
    const gen = svc.fileGeneration();
    await svc.newProject();
    expect(svc.restoreFile(ref("/x/A.chordweave"), pf.serializeProject(project.toData()), gen)).toBe(false);
    expect(svc.markUnsaved(gen)).toBe(false);
    expect(svc.currentFile()).toBeNull();
  });

  it("markUnsaved: Stand gilt als ungesichert, bis gespeichert wird", async () => {
    const { svc } = await load();
    svc.initPersistence();
    await tick();
    expect(svc.markUnsaved(svc.fileGeneration())).toBe(true);
    await tick();
    expect(svc.fileState.dirty).toBe(true);
  });

  it("merkt den Inhalts-Hash der geöffneten bzw. gespeicherten Datei", async () => {
    const { svc, fa, pf, project } = await load();
    const { contentHash } = await import("./persistence/contentHash");
    let written = "";
    fa.setProjectFileBackend({
      open: async () => null,
      save: async (text) => ((written = text), { name: "x", handle: ref("/x/x.chordweave") }),
    });
    const text = pf.serializeProject({ ...project.toData(), name: "Datei" }) + "\n";
    await svc.openProject(async () => ({ text, name: "x", handle: ref("/x/x.chordweave") }));
    expect(svc.fileState.hash).toBe(contentHash(text));
    project.name = "Anders";
    await svc.saveProject(false);
    expect(svc.fileState.hash).toBe(contentHash(written));
  });
});

describe("Klang lädt nach Öffnen bzw. Neu", () => {
  function backend(fa: Fa, text: string) {
    const writes: string[] = [];
    fa.setProjectFileBackend({
      open: async () => ({ name: "B.chordweave", text, handle: ref("/x/B.chordweave") }),
      save: async (json, _name, handle) => {
        writes.push(JSON.parse(json).name);
        return { name: "B.chordweave", handle: handle ?? ref("/x/B.chordweave") };
      },
    });
    return writes;
  }

  it("nach dem Öffnen sperrt das Laden des Klangs keine Dateivorgänge: Speichern schreibt genau einmal", async () => {
    const { svc, fa, pf, project } = await load();
    const text = pf.serializeProject({ ...project.toData(), name: "B", soundId: "pad" });
    const writes = backend(fa, text);
    h.soundHangs = true;
    await svc.openProject();
    expect(project.name).toBe("B");
    expect(svc.sound.loading).toBe("pad");
    expect(svc.fileState.busy).toBe(false);
    project.name = "B2";
    await svc.saveProject(false);
    expect(writes).toEqual(["B2"]);
  });

  it("nach „Neu“ ebenso", async () => {
    const { svc, fa, project } = await load();
    const writes = backend(fa, "");
    project.soundId = "pad";
    // Ein anderer als der aktive Klang: „Neu“ lädt den Standardklang neu, sobald der aktive abweicht.
    svc.sound.active = "pad";
    h.soundHangs = true;
    await svc.newProject();
    expect(svc.sound.loading).toBe("keys");
    expect(svc.fileState.busy).toBe(false);
    project.name = "Neu2";
    await svc.saveProject(false);
    expect(writes).toEqual(["Neu2"]);
  });
});

describe("Autosave passt zur gemerkten Datei", () => {
  // Die Desktop-App merkt die Datei sofort (chord-progressions:file); stünde im Autosave bis zu 1 s lang noch das
  // vorige Projekt, verknüpfte ein Neustart nach einem Absturz dieses mit der neuen Datei (⌘S überschriebe sie).
  const saved = () => h.store.get("chord-progressions:autosave");

  it("Öffnen schreibt den Autosave sofort (ohne Wartezeit)", async () => {
    const { svc, pf, project } = await load();
    const text = pf.serializeProject({ ...project.toData(), name: "B" });
    await svc.openProject(async () => ({ text, name: "B.chordweave", handle: ref("/x/B.chordweave") }));
    expect(JSON.parse(saved()!).name).toBe("B");
    expect(h.store.has("chord-progressions:autosave-dirty")).toBe(false);
  });

  it("Neu und Speichern schreiben ihn ebenso sofort", async () => {
    const { svc, fa, project } = await load();
    fa.setProjectFileBackend({ open: async () => null, save: async () => ({ name: "C", handle: ref("/x/C.chordweave") }) });
    project.name = "Alt";
    await svc.newProject();
    expect(JSON.parse(saved()!).name).toBe(project.name);
    project.name = "C";
    await svc.saveProject(true);
    expect(JSON.parse(saved()!).name).toBe("C");
  });
});
