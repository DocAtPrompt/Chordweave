import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Kopfleiste, Popover-Inhalte und Transportzeile mit Eingabe serverseitig gerendert (kein DOM). Dienste, Eingabe-Dienst
// und Clock als Attrappen; die Popover selbst rendern geschlossen nichts, deshalb werden ihre Inhalte einzeln geprüft.
const h = vi.hoisted(() => {
  const noop = () => {};
  return {
    desktop: false,
    services: {
      sound: { active: "piano", loading: null as string | null, progress: 0, loaded: [] as string[], muted: false, level: 0.5 },
      melodySound: { loading: null as string | null, progress: 0 },
      midiState: { status: "ready" as string, ports: [{ id: "o1", name: "IAC Bus 1" }], portId: "o1", channel: 1, melodyChannel: 2 },
      midiOut: { muted: false },
      exportState: { rendering: false },
      fileState: { dirty: false, busy: false, savedJson: "", hash: "" },
      player: { playing: false, position: 0 },
      transportState: { paused: null },
      templatePreview: { id: null },
      inputLock: { recording: false },
      exportBusy: () => false,
      midiExport: () => ({ bytes: new Uint8Array(), fileName: "x.mid" }),
      newProject: noop, openProject: noop, saveProject: noop, undo: noop, redo: noop, togglePlay: noop, stopPlayback: noop,
      selectSound: noop, selectMelodySound: noop, setAudioMuted: noop, setChordsMuted: noop, setMelodyMuted: noop,
      setMelodyVolume: noop, setMasterLevel: noop, selectMidiPort: noop, setMidiChannel: noop, setMelodyChannel: noop,
    },
    input: {
      recording: false, rec: "idle", recKind: "chords", recBar: 1, recBeat: 1, detection: null as unknown, fit: null as unknown,
      lastChord: null as unknown, hint: null as string | null, inversion: "auto" as unknown, pattern: false, grid: "beat",
      melodyGrid: "sixteenth", monitor: true, stepOn: false, stepCursor: 0, stepLength: "quarter", stepDotted: false,
      visible: false, thru: false, echoInput: false, portId: "", inputs: [{ id: "i1", name: "MPK mini" }],
    },
    controller: { learning: null as unknown, picking: null as unknown },
    clock: { mode: "off", source: "", bpm: null, running: false, waiting: false, lost: false },
  };
});

vi.mock("../platform/detect", () => ({ isDesktop: () => h.desktop, isMacDesktop: () => h.desktop, isMacPlatform: () => true }));
vi.mock("../services.svelte", () => h.services);
vi.mock("../clockService.svelte", () => ({ clockState: h.clock, clockText: () => "Ext · 120,0 BPM", clockFollowing: () => h.clock.mode === "follow" }));
vi.mock("../inputService.svelte", () => {
  const noop = () => {};
  return {
    inputState: h.input, controllerState: h.controller,
    take: noop, setPattern: noop, connectMidi: noop, showBar: noop, hideBar: noop, openControllerDialog: noop, selectInput: noop,
    setThru: noop, setClockMode: noop, setClockSource: noop, setGrid: noop, setMelodyGrid: noop, setMonitor: noop,
    setStepEntry: noop, setStepLength: noop, setStepDotted: noop, stepRest: noop, stepBack: noop, stopRecording: noop,
    toggleRecording: noop, toggleMelodyRecording: noop, cancelControllerLearn: noop, cancelChordPick: noop,
  };
});
vi.mock("./voiceActions", () => ({ openMigration: () => {}, openRevoice: () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { default: Header } = await import("./Header.svelte");
const { default: TransportBar } = await import("./TransportBar.svelte");
const { default: SoundMenu } = await import("./SoundMenu.svelte");
const { default: MidiMenu } = await import("./MidiMenu.svelte");
const { default: VoiceMenu } = await import("./VoiceMenu.svelte");
const { default: SettingsMenu } = await import("./SettingsMenu.svelte");
const { default: FileMenu } = await import("./FileMenu.svelte");
const { default: KeyMenu } = await import("./KeyMenu.svelte");
const { default: MeterMenu } = await import("./MeterMenu.svelte");
const { default: RecordSettings } = await import("./RecordSettings.svelte");
const { default: DetectionMenu } = await import("./DetectionMenu.svelte");
const { default: StepEntryBar } = await import("./StepEntryBar.svelte");
const { default: ControllerHint } = await import("./ControllerHint.svelte");
const { t, setLocale } = await import("../i18n/locale.svelte");
const { project, ProjectStore } = await import("../store/project.svelte");
const { uiSettings } = await import("./uiSettings.svelte");
const { makeChord } = await import("../theory");
const { meterChoices } = await import("./meterDialogs");

const noop = () => {};
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Öffnende Tags der Knöpfe. */
const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const button = (html: string, label: string) => buttons(html).find((b) => attr(b, "aria-label") === label);
const isDisabled = (tag: string | undefined) => !!tag && /\sdisabled(?=[\s=>]|$)/.test(tag);

beforeEach(() => {
  setLocale("de");
  h.desktop = false;
  Object.assign(h.input, { recording: false, rec: "idle", recKind: "chords", visible: false, stepOn: false, thru: false, echoInput: false, detection: null, fit: null, lastChord: null, hint: null });
  Object.assign(h.services.midiState, { status: "ready", portId: "o1" });
  Object.assign(h.clock, { mode: "off", running: false, lost: false });
  h.controller.learning = null;
  h.controller.picking = null;
  uiSettings.recordKind = "chords";
  project.load(new ProjectStore().toData());
});

describe("Kopfleiste", () => {
  it("eine Zeile: Projekt, Datei ▾, Vorlagen, Export, ↶ ↷ · Tonart, Taktart, Vierklänge · Klang, MIDI, Stimmführung, Ansicht, Einstellungen", () => {
    const { body } = render(Header);
    const labels = buttons(body).map((b) => attr(b, "aria-label"));
    expect(labels).toEqual([
      t("bar2c.file"), t("header.library"), t("header.export"), t("common.undo"), t("common.redo"),
      `${t("bar2c.keyLabel")}: C Dur`, `${t("bar2c.meterLabel")}: 4/4`, t("header.sevenths"),
      t("bar2c.sound"), "MIDI: verbunden", `${t("header.voiceLeading")}: Jazz/Pop`, t("view.title"), t("bar2c.settings"),
    ]);
    expect(body).toContain(`aria-label="${t("header.projectName")}"`);
  });

  it("Popover-Knöpfe: aria-haspopup, aria-expanded, Tooltip", () => {
    const { body } = render(Header);
    const menus = buttons(body).filter((b) => /aria-haspopup="dialog"/.test(b));
    expect(menus).toHaveLength(8);
    for (const b of menus) {
      expect(attr(b, "aria-expanded")).toBe("false");
      expect(attr(b, "title")).toBeTruthy();
    }
  });

  it("Datei ▾ nur im Browser (Desktop-App: Menüleiste)", () => {
    h.desktop = true;
    const { body } = render(Header);
    expect(button(body, t("bar2c.file"))).toBeUndefined();
    expect(button(body, t("header.library"))).toBeDefined();
  });

  it("Tonart, Taktart, Vorlagen, Export und ↶ ↷ gesperrt während der Aufnahme; Klang, MIDI, Einstellungen nicht", () => {
    h.input.recording = true;
    const { body } = render(Header);
    for (const l of [`${t("bar2c.keyLabel")}: C Dur`, `${t("bar2c.meterLabel")}: 4/4`, t("header.library"), t("header.export"), t("common.undo")]) {
      expect(isDisabled(button(body, l)), l).toBe(true);
    }
    for (const l of [t("bar2c.sound"), "MIDI: verbunden", t("bar2c.settings")]) expect(isDisabled(button(body, l)), l).toBe(false);
  });

  it("MIDI-Knopf zeigt den Zustand im Namen: stumm, Clock, Warnung", () => {
    h.input.thru = true;
    h.input.echoInput = true;
    Object.assign(h.clock, { mode: "follow", running: true });
    const { body } = render(Header);
    const midi = buttons(body).find((b) => attr(b, "aria-label")?.startsWith("MIDI:"));
    expect(attr(midi!, "aria-label")).toBe(`MIDI: verbunden · ${t("bar2c.midiClock.running")} · ${t("input.thruEcho")}`);
    expect(body).toContain("warn-dot");
    expect(body).toMatch(/class="clock-dot[^"]*\brunning\b/);
  });

  it("altes Projekt: Stimmführung zeigt das Kennzeichen", () => {
    project.load({ ...project.toData(), legacyVoicing: true });
    const { body } = render(Header);
    expect(button(body, `${t("header.voiceLeading")}: ${t("header.legacyVoicing")}`)).toBeDefined();
  });
});

describe("Popover-Inhalte", () => {
  it("Klang: Akkordklang + Stumm, Melodieklang + Stumm + Lautstärke, Gesamtlautstärke, Ton aus", () => {
    const { body } = render(SoundMenu);
    expect(body).toContain(`aria-label="${t("header.sound")}"`);
    expect(body).toContain(`aria-label="${t("melodyOut.sound")}"`);
    const words = text(body);
    for (const k of ["melodyOut.chordsMute", "melodyOut.mute", "melodyOut.volume", "bar2c.level", "header.mute"] as const) expect(words).toContain(t(k));
    expect(body.match(/type="range"/g)).toHaveLength(2);
  });

  it("MIDI: Ausgang, beide Kanäle, stumm, Eingang, Thru, Clock, Live-Eingabe, Controller", () => {
    const { body } = render(MidiMenu, { props: { close: noop } });
    const words = text(body);
    for (const k of ["header.midiOutput", "header.midiMute", "input.inputLabel", "input.thru", "input.clockOff", "input.clockFollow", "bar2c.liveShow", "bar2c.controller"] as const) {
      expect(words, k).toContain(t(k));
    }
    expect(body).toContain(`aria-label="${t("header.midiChannel")}"`);
    expect(body).toContain(`aria-label="${t("melodyOut.channel")}"`);
    expect(words).toContain("MPK mini");
  });

  it("MIDI: nicht verbunden → Verbinden (Browser); Thru-Warnungen", () => {
    h.services.midiState.status = "idle";
    expect(text(render(MidiMenu, { props: { close: noop } }).body)).toContain(t("header.connectMidi"));
    h.services.midiState.status = "ready";
    h.input.thru = true;
    h.services.midiState.portId = "";
    expect(text(render(MidiMenu, { props: { close: noop } }).body)).toContain(t("input.thruNoOutput"));
    h.input.echoInput = true;
    expect(text(render(MidiMenu, { props: { close: noop } }).body)).toContain(t("input.thruEcho"));
  });

  it("MIDI: Clock folgen zeigt Quelle und Zustand", () => {
    h.clock.mode = "follow";
    const { body } = render(MidiMenu, { props: { close: noop } });
    expect(text(body)).toContain(t("input.clockSource"));
    expect(text(body)).toContain("Ext · 120,0 BPM");
  });

  it("Stimmführung: drei Stile mit Kurzbeschreibung, nachführen, Neu führen …", () => {
    const { body } = render(VoiceMenu, { props: { close: noop } });
    expect(body.match(/type="radio"/g)).toHaveLength(3);
    const words = text(body);
    for (const v of ["jazzPop", "classical", "off"] as const) {
      expect(words).toContain(t(`header.voiceLeadingStyles.${v}`));
      expect(words).toContain(t(`header.voiceLeadingHints.${v}`));
    }
    expect(words).toContain(t("header.autoRevoice"));
    expect(words).toContain(t("bar2c.revoiceDots"));
  });

  it("Stimmführung im alten Projekt: Kennzeichen, alter Schalter, Umstellen", () => {
    project.load({ ...project.toData(), legacyVoicing: true });
    const { body } = render(VoiceMenu, { props: { close: noop } });
    const words = text(body);
    expect(body).not.toContain('type="radio"');
    for (const k of ["header.legacyVoicing", "header.autoVoiceLead", "header.migrateVoicing"] as const) expect(words).toContain(t(k));
  });

  it("Einstellungen: Sprache und Theme als Schalter, darunter „Über Chordweave …“", () => {
    const { body } = render(SettingsMenu);
    const pressed = buttons(body).filter((b) => attr(b, "aria-pressed") !== undefined);
    expect(pressed).toHaveLength(5);
    expect(buttons(body)).toHaveLength(6);
    expect(text(body)).toContain(t("settings.themes.auto"));
    expect(text(body).trim().endsWith(t("about.open"))).toBe(true);
  });

  it("Datei: Neu, Öffnen, Speichern, Speichern unter (Neu/Öffnen gesperrt während der Aufnahme)", () => {
    h.input.recording = true;
    const { body } = render(FileMenu, { props: { close: noop } });
    expect(buttons(body).map(isDisabled)).toEqual([true, true, false, false]);
    expect(text(body)).toContain(t("header.saveAs"));
  });

  it("Tonart: 17 Grundtöne und Skala; Taktart mit Gruppierungen", () => {
    expect(buttons(render(KeyMenu).body)).toHaveLength(17);
    const meters = render(MeterMenu).body;
    expect(buttons(meters).filter((b) => attr(b, "aria-pressed") === "true")).toHaveLength(1);
    expect(buttons(meters)).toHaveLength(meterChoices().length);
  });
});

describe("Transportzeile mit Eingabe", () => {
  it("● Aufnahme mit Umschalter Akkorde | Melodie, Aufnahme-Einstellungen, ✎ Schritt, Akkorde M, Melodie M", () => {
    const { body } = render(TransportBar);
    expect(button(body, t("bar2c.recordLabels.chords"))).toBeDefined();
    const kinds = buttons(body).filter((b) => attr(b, "title") === t("bar2c.recordLabels.chords") || attr(b, "title") === t("bar2c.recordLabels.melody"));
    expect(kinds.map((b) => attr(b, "aria-pressed"))).toEqual(["true", "false"]);
    expect(button(body, t("bar2c.recSettings"))).toBeDefined();
    expect(button(body, t("melodyInput.step"))).toBeDefined();
    expect(button(body, t("melodyOut.chordsMute"))).toBeDefined();
    expect(button(body, t("melodyOut.mute"))).toBeDefined();
    // ohne aktive Live-Eingabe keine Live-Gruppe, im Browser kein Ziehgriff
    expect(body).not.toContain(`aria-label="${t("bar2c.live")}"`);
    expect(text(body)).not.toContain(t("transport.drag"));
  });

  it("gemerkte Stellung Melodie; während der Aufnahme gesperrt, ● beendet, Position groß", () => {
    uiSettings.recordKind = "melody";
    expect(button(render(TransportBar).body, t("bar2c.recordLabels.melody"))).toBeDefined();
    Object.assign(h.input, { recording: true, rec: "countIn", recKind: "chords", recBeat: 3 });
    const { body } = render(TransportBar);
    const rec = button(body, t("bar2c.stopRecording"));
    expect(attr(rec!, "aria-pressed")).toBe("true");
    const kinds = buttons(body).filter((b) => attr(b, "title") === t("bar2c.recordKindLocked"));
    expect(kinds).toHaveLength(2);
    expect(kinds.every(isDisabled)).toBe(true);
    // zeigt die Art der laufenden Aufnahme, nicht die gemerkte
    expect(kinds.map((b) => attr(b, "aria-pressed"))).toEqual(["true", "false"]);
    expect(body).toContain("recpos");
    // Kurzform in der Anzeige (Platz der Position), Langform im title
    expect(text(body)).toContain(t("bar2c.recShort.countIn", { beat: 3 }));
    expect(body).toContain(`title="${t("input.recCountIn", { beat: 3 })}"`);
    expect(isDisabled(button(body, t("melodyInput.step")))).toBe(true);
  });

  it("Live-Gruppe bei aktiver Eingabe: erkannter Akkord (Popover), Übernehmen, Bass auto · Q · W · E, Pattern", () => {
    h.input.visible = true;
    h.input.lastChord = makeChord("G", "7");
    const { body } = render(TransportBar);
    expect(body).toContain(`aria-label="${t("bar2c.live")}"`);
    const detect = buttons(body).find((b) => attr(b, "aria-label")?.startsWith("Erkannt:"));
    expect(attr(detect!, "aria-label")).toBe(t("bar2c.detected", { chord: "G7" }));
    expect(attr(detect!, "aria-haspopup")).toBe("dialog");
    expect(text(body)).toContain(t("input.take"));
    expect(body).toContain(`aria-label="${t("bar2c.bassLabel")}"`);
    for (const k of ["Q", "W", "E"]) expect(text(body)).toContain(` ${k} `);
    expect(text(body)).toContain(t("input.pattern"));
  });

  it("Desktop-App: Ziehgriff „⠿ MIDI“", () => {
    h.desktop = true;
    expect(text(render(TransportBar).body)).toContain(t("transport.drag"));
  });

  it("Aufnahme-Einstellungen: Raster passend zur Art und Mithören", () => {
    const chords = text(render(RecordSettings).body);
    expect(chords).toContain(t("input.grids.bar"));
    expect(chords).toContain(t("melodyInput.monitor"));
    uiSettings.recordKind = "melody";
    const melody = text(render(RecordSettings).body);
    expect(melody).toContain(t("melodyInput.grids.sixteenth"));
    expect(melody).not.toContain(t("input.grids.half"));
  });

  it("Details der Erkennung: zuletzt erkannt bzw. Spielhinweis", () => {
    expect(text(render(DetectionMenu).body)).toContain(t("input.playHint"));
    h.input.lastChord = makeChord("D", "m7");
    expect(text(render(DetectionMenu).body)).toContain(t("input.lastDetectedTitle"));
  });
});

describe("Leiste der Schritt-Eingabe und Hinweisleiste des Controllers", () => {
  it("rendert nur bei aktiver Schritt-Eingabe: Notenwerte, punktiert, Pause, zurück, Marke, Fertig", () => {
    expect(text(render(StepEntryBar).body).trim()).toBe("");
    h.input.stepOn = true;
    h.input.stepCursor = 4;
    project.insertAt(0, makeChord("C", "maj"), 4);
    const { body } = render(StepEntryBar);
    const words = text(body);
    for (const l of ["sixteenth", "eighth", "quarter", "half", "whole"] as const) expect(words).toContain(t(`melodyInput.lengths.${l}`));
    for (const k of ["melodyInput.dotted", "bar2c.stepRest", "bar2c.stepDone"] as const) expect(words).toContain(t(k));
    expect(button(body, t("melodyInput.back"))).toBeDefined();
    expect(words).toContain(t("bar2c.stepMark", { position: t("transport.position", { bar: 2, beat: 1 }) }));
    expect(body).toContain('role="toolbar"');
  });

  it("Lernen bzw. Akkord wählen: Hinweis mit Abbrechen, sonst nichts", () => {
    expect(text(render(ControllerHint).body).trim()).toBe("");
    h.controller.learning = { kind: "assign" };
    const learn = text(render(ControllerHint).body);
    expect(learn).toContain(t("input.assignHint"));
    expect(learn).toContain(t("common.cancel"));
    h.controller.learning = null;
    h.controller.picking = { bank: "a", index: 2 };
    expect(text(render(ControllerHint).body)).toContain(t("common.cancel"));
  });
});
