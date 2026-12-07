/**
 * Desktop-App (Tauri): verbindet die Plattform-Teile (`src/platform/desktop/*`) mit der App – Menüleiste,
 * „Zuletzt geöffnet“, Dateien aus dem Finder, gemerkter Dateipfad, App Nap, MIDI-Start. Nur per `import()` aus
 * `main.ts` geladen, wenn die App als Desktop-App läuft.
 */
import { untrack } from "svelte";
import { clockState } from "./clockService.svelte";
import { t } from "./i18n/locale.svelte";
import { connectMidi, inputState } from "./inputService.svelte";
import { setDownloadHandler } from "./export/download";
import { REPO_URL } from "./links";
import { contentHash } from "./persistence/contentHash";
import { setProjectFileBackend } from "./persistence/fileAccess";
import { ActivityGate, activityNeeded, isActivityMessage } from "./platform/activity";
import { setAsk } from "./platform/ask";
import { DeferredOpen } from "./platform/deferredOpen";
import { setActivity } from "./platform/desktop/activity";
import {
  desktopFileBackend, fileExists, isPathRef, nativeAsk, onFilesOpened, openExternal, openPath, pathRef, readFile,
  saveExport,
} from "./platform/desktop/files";
import { onBeforeExit, requestQuit } from "./platform/desktop/exit";
import { onMenu, setMenu } from "./platform/desktop/menu";
import { drainMidiShim, installMidiShim } from "./platform/desktop/midiShim";
import { tauriMidiTransport } from "./platform/desktop/midiTransport";
import { parseFileMemory, restoreDecision, serializeFileMemory, type FileMemory } from "./platform/fileMemory";
import { actionEnabled, buildMenu, type MenuAction, type MenuPlatform, type MenuState } from "./platform/menuModel";
import { addRecent, parseRecent, recentLabels, removeRecent } from "./platform/recent";
import {
  currentFile, exportState, fileGeneration, fileState, markUnsaved, midiState, newProject, openProject, player,
  recordingBusy, redo, restoreFile, selectMidiPort, undo,
} from "./services.svelte";
import { prepareExit, saveWithPendingInput, textFieldFocused } from "./ui/commands";
import { openLeadsheet } from "./ui/leadsheetPrint";
import { showToast } from "./ui/toast.svelte";
import { anyDialogOpen, popoverOpen, ui } from "./ui/uiState.svelte";
import { toggleViewArea, uiSettings } from "./ui/uiSettings.svelte";
import type { ViewArea } from "./ui/view";
import { fieldViewKeys } from "./ui/viewGuard";

const RECENT_KEY = "chord-progressions:recent";
const FILE_KEY = "chord-progressions:file";
const OWN_OUTPUT_ID = "chordweave-out";

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Speicher voll/gesperrt: nur Komfort (Liste, Pfad), nicht kritisch.
  }
}

const recent = $state({ paths: parseRecent(readStorage(RECENT_KEY)) });

function setRecent(paths: string[]): void {
  recent.paths = paths;
  writeStorage(RECENT_KEY, JSON.stringify(paths));
}

const rememberPath = (path: string) => setRecent(addRecent(recent.paths, path));

async function openFromPath(path: string, fromFinder = false): Promise<void> {
  if (!(await fileExists(path))) {
    setRecent(removeRecent(recent.paths, path));
    showToast(t("desktop.fileMissing", { name: pathRef(path).name }), "error");
    return;
  }
  // Inzwischen begann ein Dateivorgang (z. B. Sichern-Dialog): die Finder-Datei zurückstellen statt verwerfen.
  if (fromFinder && fileState.busy) {
    finderFiles.offer(path);
    return;
  }
  await openProject(() => openPath(path));
}

/** Finder-Dateien, die während eines Dateivorgangs kommen, öffnen nach dessen Ende (Effekt in `startDesktop`). */
const finderFiles = new DeferredOpen(
  () => fileState.busy,
  (path) => void openFromPath(path, true),
);

/** Dateien aus dem Finder: die erste öffnen (ein Projekt zur Zeit), bei mehreren darauf hinweisen. */
function openFromFinder(paths: string[]): void {
  if (!paths.length) return;
  if (paths.length > 1) showToast(t("desktop.onlyFirstFile", { name: pathRef(paths[0]).name }));
  finderFiles.offer(paths[0]);
}

/** Sperren des Menüs (reaktiv; auch `runMenu` prüft sie – ein Kürzel kann vor dem Neuzeichnen ankommen). */
function menuState(): MenuState {
  return {
    recent: recentLabels(recent.paths),
    busy: inputState.recording || exportState.rendering,
    fileBusy: fileState.busy,
    // Alle Dialoge: Export, Vorlagen, Controller, Neu führen, Umstellung. Die Fenster an der Timeline (Fähnchen,
    // Transponieren – `ui.keyDialog` –, „!“) zählen über `popover`, nicht hier.
    dialog: anyDialogOpen(),
    printing: ui.printing,
    // Popover: sperrt wie ein Dialog, ohne die App inert zu machen.
    popover: popoverOpen(),
    view: { palette: uiSettings.view.palette, side: uiSettings.view.side, pattern: uiSettings.view.pattern },
  };
}

/**
 * Menü neu zeichnen, obwohl sich der Zustand nicht geändert hat: ein Häkchen-Eintrag schaltet sein Häkchen beim Klick
 * selbst um – wird die Aktion abgelehnt, stimmte es sonst nicht mehr.
 */
const menuRedraw = $state({ n: 0 });

/** Häkchen-Einträge der Darstellung und ihr Bereich. */
const VIEW_ACTIONS: Partial<Record<MenuAction, ViewArea>> = { viewPalette: "palette", viewSide: "side", viewPattern: "pattern" };

function runMenu(action: MenuAction): void {
  const viewArea = VIEW_ACTIONS[action];
  if (!actionEnabled(action, menuState())) {
    if (viewArea) menuRedraw.n++;
    return;
  }
  if (action.startsWith("recent:")) {
    const path = recent.paths[Number(action.slice("recent:".length))];
    if (path) void openFromPath(path);
    return;
  }
  switch (action) {
    case "new":
      void newProject();
      break;
    case "open":
      void openProject();
      break;
    case "save":
      void saveWithPendingInput(false);
      break;
    case "saveAs":
      void saveWithPendingInput(true);
      break;
    case "export":
      if (!recordingBusy()) ui.exportOpen = true;
      break;
    case "print":
      openLeadsheet("all").catch((err: unknown) => {
        console.error("Leadsheet fehlgeschlagen", err);
        showToast(t("export.leadsheet.failed"), "error");
      });
      break;
    case "undo":
      if (textFieldFocused()) document.execCommand("undo");
      else undo();
      break;
    case "redo":
      if (textFieldFocused()) document.execCommand("redo");
      else redo();
      break;
    case "recentClear":
      setRecent([]);
      break;
    case "viewPalette":
    case "viewSide":
    case "viewPattern":
      // Nicht als Kürzel aus einem Feld (die Seite hat es gerade dort gesehen) – ein Mausklick ins Menü bei
      // fokussiertem Feld wirkt; abgelehnt → Häkchen neu zeichnen.
      if (!viewArea || fieldViewKeys.consume(performance.now()) || !toggleViewArea(viewArea)) menuRedraw.n++;
      break;
    case "github":
      void openExternal(REPO_URL);
      break;
    case "aboutApp":
      ui.aboutOpen = true;
      break;
    case "exit":
      // Windows/Linux: wie das Schließen des Fensters (Rust fragt die Seite per before-exit, sie sichert und löst).
      void requestQuit().catch((err: unknown) => console.error("Beenden", err));
      break;
  }
}

/**
 * Datei vom letzten Mal wieder als Speicherziel nehmen (Autosave hat das Projekt schon wiederhergestellt) – nur, wenn
 * sie unverändert ist. Fehlt sie oder wurde sie außerhalb geändert, gilt der Stand als ungesichert (die einzige Kopie
 * ist der Autosave) und ⌘S fragt nach einem Ort. `gen`: Generation beim Start (inzwischen geladen → nichts tun).
 */
async function restoreLastFile(memory: FileMemory | null, gen: number): Promise<void> {
  if (!memory) return;
  try {
    const exists = await fileExists(memory.path);
    const text = exists ? await readFile(memory.path) : null;
    const decision = restoreDecision(memory, exists, text === null ? null : contentHash(text));
    if (decision === "link" && text !== null && restoreFile(pathRef(memory.path), text, gen)) return;
    if (markUnsaved(gen) && decision === "changed") {
      showToast(t("desktop.fileChanged", { name: pathRef(memory.path).name }), "error");
    }
  } catch (err) {
    console.error("Letzte Datei nicht lesbar", err);
    markUnsaved(gen);
  }
}

/** Zeitkritisch (reaktiv): Wiedergabe, Aufnahme, laufende DAW, gehaltene Live-Akkorde bzw. Pattern-Schalter. */
const timeCritical = () =>
  activityNeeded({
    playing: player.playing,
    recording: inputState.recording,
    clockRunning: clockState.running,
    holding: inputState.holding,
  });

/** Ein Startschritt (`name` nur für die Konsole); ein Fehler darf die übrigen nicht verhindern (sonst z. B. kein MIDI und kein Menü). */
async function step(name: string, fn: () => unknown): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`Desktop-Start (${name}) fehlgeschlagen`, err);
  }
}

/** MIDI verbinden (ohne Freigabe), eigenen Ausgang vorwählen, Live-Spiel hält die Aktivität. */
async function startMidi(gate: ActivityGate): Promise<void> {
  await connectMidi();
  if (!midiState.portId && midiState.ports.some((p) => p.id === OWN_OUTPUT_ID)) selectMidiPort(OWN_OUTPUT_ID);
  if (midiState.status !== "ready") return;
  // Live-Spiel über MIDI-In (z. B. Thru zu einem Synth, während die DAW vorn ist): Aktivität mit Nachlauf halten.
  const access = await navigator.requestMIDIAccess();
  const ping = (e: Event) => {
    if (!isActivityMessage((e as MIDIMessageEvent).data)) return;
    gate.update(true);
    gate.update(timeCritical());
  };
  const watch = (input: MIDIInput) => input.addEventListener("midimessage", ping);
  access.inputs.forEach(watch);
  access.addEventListener("statechange", (e) => {
    const port = (e as MIDIConnectionEvent).port;
    if (port?.type === "input" && port.state === "connected") watch(port as MIDIInput);
  });
}

/** Aufgerufen aus `main.ts` nach dem Einhängen der App. */
export async function startDesktop(opts: { mac: boolean }): Promise<void> {
  const platform: MenuPlatform = opts.mac ? "mac" : "other";
  if (opts.mac) await step("midiShim", () => installMidiShim(tauriMidiTransport));
  setAsk((message) => nativeAsk(message, { ok: t("common.ok"), cancel: t("common.cancel") }));
  setProjectFileBackend(desktopFileBackend());
  // Exporte (MIDI, WAV, Text, Controller-Belegung) über den Sichern-Dialog statt still in „Downloads“.
  setDownloadHandler((blob, fileName) => {
    saveExport(blob, fileName).then(
      (path) => path && showToast(t("toasts.saved", { name: pathRef(path).name })),
      (err: unknown) => {
        console.error("Export speichern", err);
        showToast(t("toasts.saveFailed"), "error");
      },
    );
  });
  // Vor dem Effekt unten lesen (er schreibt den Eintrag neu).
  const lastFile = parseFileMemory(readStorage(FILE_KEY));
  const startGen = fileGeneration();

  const gate = new ActivityGate((on) => void setActivity(on).catch(() => {}));
  await step("effects", () =>
    $effect.root(() => {
      // Menüleiste: neu bei Sprachwechsel, Sperren, „Zuletzt geöffnet“ und abgelehnten Häkchen-Einträgen.
      $effect(() => {
        void menuRedraw.n;
        const menus = buildMenu((k) => t(`menu.${k}`), menuState(), platform);
        void setMenu(menus).catch((err: unknown) => console.error("Menü", err));
      });
      // Speicherziel mit Prüfsumme merken (Neustart: wieder dorthin speichern, wenn unverändert) und erst nach
      // erfolgreichem Laden bzw. Speichern in „Zuletzt geöffnet“ aufnehmen.
      $effect(() => {
        const ref = currentFile();
        const hash = fileState.hash;
        writeStorage(FILE_KEY, isPathRef(ref) ? serializeFileMemory({ path: ref.path, hash: hash || null }) : null);
        if (isPathRef(ref)) untrack(() => rememberPath(ref.path));
      });
      // Zurückgestellte Finder-Datei öffnen, sobald kein Dateivorgang mehr läuft.
      $effect(() => {
        if (!fileState.busy) untrack(() => finderFiles.release());
      });
      // Kein App Nap, solange zeitkritisch gearbeitet wird (Wiedergabe und Pattern-Schalter planen in JavaScript voraus).
      $effect(() => {
        gate.update(timeCritical());
      });
    }),
  );
  // Menü, Beenden und MIDI zuerst und unabhängig voneinander; die gemerkte Datei danach (blockiert nichts).
  await Promise.all([
    step("menu", () => onMenu(runMenu)),
    // Vor dem Beenden (⌘Q, Fenster schließen): Eingabe übernehmen, Autosave schreiben, Töne lösen, Note-Offs bis zu Rust.
    step("exit", () =>
      onBeforeExit(async () => {
        await prepareExit();
        await drainMidiShim();
      }),
    ),
    step("midi", () => startMidi(gate)),
    (async () => {
      await step("lastFile", () => restoreLastFile(lastFile, startGen));
      // Dateien aus dem Finder erst danach (Rust hält sie bis dahin bereit): die Reihenfolge ist so eindeutig.
      await step("finder", () => onFilesOpened(openFromFinder));
    })(),
  ]);
}
