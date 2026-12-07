<script lang="ts">
  import { saveWithPendingInput } from "./ui/commands";
  import { onMount, untrack } from "svelte";
  import {
    exportState, initPersistence, player, redo, saveProject, sound, stopPlayback, stopTemplatePreview, templatePreview,
    togglePlay, undo,
  } from "./services.svelte";
  import {
    cancelChordPick, cancelControllerLearn, closeControllerDialog, controllerState, handleKeyDown, handleKeyUp, inputState,
    releaseKeys, stopRecording,
  } from "./inputService.svelte";
  import { clockFollowing, restartPlayback } from "./clockService.svelte";
  import { blocksKeyPlay, releasesKeyChord } from "./input/keys";
  import { DEFAULT_BPM, clampBpm, project } from "./store/project.svelte";
  import AboutDialog from "./ui/AboutDialog.svelte";
  import ControllerDialog from "./ui/ControllerDialog.svelte";
  import ExportDialog from "./ui/ExportDialog.svelte";
  import Header from "./ui/Header.svelte";
  import LibraryDialog from "./ui/LibraryDialog.svelte";
  import Toasts from "./ui/Toasts.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import { allowsNativeContextMenu } from "./ui/contextMenu";
  import { restartDependencies } from "./ui/restartWatch.svelte";
  import { anyDialogOpen, migrationOpen, ui } from "./ui/uiState.svelte";
  import MigrationDialog from "./ui/MigrationDialog.svelte";
  import RevoiceDialog from "./ui/RevoiceDialog.svelte";
  import { closeMigration, closeRevoice } from "./ui/voiceActions";
  import { handleMelodyKey, melodyFocusIn } from "./ui/melodyActions";
  import { isMacPlatform } from "./platform/detect";
  import { toggleViewArea } from "./ui/uiSettings.svelte";
  import { FIELD_SELECTOR, viewShortcut } from "./ui/view";
  import { fieldViewKeys } from "./ui/viewGuard";

  onMount(() => initPersistence());

  // Dialoge fangen den Fokus: die App ist währenddessen inert; danach bekommt das zuletzt
  // fokussierte Element der App den Fokus zurück.
  const dialogOpen = $derived(anyDialogOpen());
  let appEl = $state<HTMLDivElement>();
  let lastAppFocus: HTMLElement | null = null;
  let wasOpen = false;

  function onAppFocusIn(e: FocusEvent) {
    if (e.target instanceof HTMLElement) lastAppFocus = e.target;
  }

  $effect(() => {
    const open = dialogOpen;
    // Läuft nach dem DOM-Update: Dialog ist entfernt, inert aufgehoben.
    if (wasOpen && !open && lastAppFocus?.isConnected && appEl?.contains(lastAppFocus)) lastAppFocus.focus();
    wasOpen = open;
  });

  const RESTART_DELAY_MS = 150;

  // Nur bei geändertem Klang bzw. Abspielbereich: ein Tonartwechsel deutet nur neu und startet nicht neu.
  const restartDeps = restartDependencies(project);
  $effect(() => {
    restartDeps();
    void sound.active;
    // Während einer Vorlagen-Vorschau nicht auf die Timeline umschalten.
    if (!untrack(() => player.playing) || untrack(() => templatePreview.id)) return;
    // Nach Stop innerhalb der Verzögerung nicht wieder starten.
    // Auch eine inzwischen gestartete Vorlagen-Vorschau nicht überschreiben.
    // Mit Clock „folgen“ an der DAW-Position, sonst ab Bereichsbeginn.
    const t = setTimeout(() => untrack(() => player.playing && !templatePreview.id && restartPlayback()), RESTART_DELAY_MS);
    return () => clearTimeout(t);
  });

  // Tempo (BPM-Feld, BPM-Regler) während der Wiedergabe gleitend übernehmen statt neu zu starten; bei Clock „folgen“
  // gilt das Clock-Tempo.
  $effect(() => {
    const bpm = clampBpm(project.bpm, DEFAULT_BPM);
    untrack(() => {
      if (player.playing && !templatePreview.id && !clockFollowing()) player.setTempo(bpm, 0.05);
    });
  });

  /** Mac-Tastatur: Ansichts-Kürzel ⌘⌥1–3 statt Strg+Umschalt+1–3. */
  const MAC = isMacPlatform();

  const CONTROLS = "button, [role=button], a, summary";
  // Leertaste: nur native Bedienelemente aktivieren selbst; Timeline-Blöcke (role=button) nicht.
  const NATIVE_ACTIVATORS = "button, a, summary, input, select, textarea";

  /** Rechte Maustaste: kein Browser-Menü außer in Texteingaben; eigene Menüs öffnen die Komponenten selbst. */
  function onContextMenu(e: MouseEvent) {
    if (!allowsNativeContextMenu(e.target instanceof HTMLElement ? e.target : null)) e.preventDefault();
  }

  function onKey(e: KeyboardEvent) {
    const target = e.target instanceof Element ? e.target : null;
    // macOS: Ziffer gehalten, Cmd gedrückt, Ziffer losgelassen → kein keyup; Akkord sonst hängend.
    if (releasesKeyChord(e)) releaseKeys();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void saveWithPendingInput(e.shiftKey);
      return;
    }
    // Bei offenem Export-Dialog: Escape schließt ihn auch aus Eingabefeldern; sonst keine globalen Kürzel.
    if (ui.exportOpen) {
      if (e.key === "Escape" && !exportState.rendering) ui.exportOpen = false;
      return;
    }
    // Vorlagen-Dialog: Escape schließt ihn (auch aus dem Suchfeld); sonst keine globalen Kürzel.
    if (ui.libraryOpen) {
      if (e.key === "Escape") {
        stopTemplatePreview();
        ui.libraryOpen = false;
      }
      return;
    }
    // Fähnchen-Fenster und „Auswahl transponieren …“ sind Fenster des gemeinsamen Bauteils in der Timeline: Escape und
    // App-Kürzel fangen sie selbst ab (`Popover.svelte`).
    // Stimmführung: Escape schließt „Neu führen“ bzw. beantwortet die Umstellungs-Rückfrage mit „So lassen“.
    if (ui.revoiceOpen) {
      if (e.key === "Escape") closeRevoice();
      return;
    }
    if (migrationOpen()) {
      if (e.key === "Escape") closeMigration(false);
      return;
    }
    // „Über Chordweave“: Escape schließt; sonst keine globalen Kürzel.
    if (ui.aboutOpen) {
      if (e.key === "Escape") ui.aboutOpen = false;
      return;
    }
    // Controller-Dialog: Escape bricht erst das Lernen ab, ein zweites schließt ihn; sonst keine globalen Kürzel.
    if (ui.controllerOpen) {
      if (e.key === "Escape") {
        if (controllerState.learning) cancelControllerLearn();
        else closeControllerDialog();
      }
      return;
    }
    // „Auf Pad legen …“ bzw. „Akkord wählen“: Escape bricht ab (auch aus Eingabefeldern).
    if (e.key === "Escape" && controllerState.learning) {
      cancelControllerLearn();
      return;
    }
    if (e.key === "Escape" && controllerState.picking) {
      cancelChordPick();
      return;
    }
    // Während der Aufnahme beendet die Leertaste sie (auch auf Bedienelementen).
    if (inputState.recording && e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) stopRecording();
      return;
    }
    // Tastatur-Spiel: 1–7 (Umschalt, Alt), Q/W/E, R – nicht aus Text-/Zahlenfeldern, Auswahllisten, Textbereichen.
    const field = target?.closest(FIELD_SELECTOR);
    if (blocksKeyPlay(field instanceof HTMLElement ? field : null)) {
      // Ein Ansichts-Kürzel aus einem Feld geht ohne preventDefault weiter – in der Desktop-App an das Menü
      // „Darstellung“, das es am Zeitstempel erkennt und ablehnt.
      if (viewShortcut(e, MAC)) fieldViewKeys.mark(performance.now());
      return;
    }
    // Ansicht: Palette, Seitenleiste, Pattern-Editor ein-/ausblenden – nicht in Texteingaben und nicht bei offenem
    // Dialog (beides oben). Desktop-App: in WKWebView fängt laut Messung mit echten NSEvents je Kürzel entweder die
    // Seite oder das Menü „Darstellung“ ab, nie beide; die Seite ruft preventDefault. Unter Windows ungeprüft – deshalb
    // ignoriert `toggleViewArea` einen zweiten Aufruf desselben Bereichs innerhalb von 150 ms.
    const area = viewShortcut(e, MAC);
    if (area) {
      e.preventDefault();
      if (!e.repeat) toggleViewArea(area);
      return;
    }
    // Melodie: ausgewählte Note (Pfeiltasten, Entf, Escape) bzw. Schritt-Eingabe (Backspace, 0).
    if (handleMelodyKey(e)) {
      e.preventDefault();
      return;
    }
    if (handleKeyDown(e, false)) {
      e.preventDefault();
      return;
    }
    // Übrige Kürzel nicht auf Checkboxen u. Ä. (Leertaste schaltet sie selbst).
    if (field) return;
    // Auf fokussierten Bedienelementen lösen Enter/Leertaste deren eigene Aktion aus.
    const onControl = !!target?.closest(CONTROLS);
    const mod = e.metaKey || e.ctrlKey;
    const anyMod = mod || e.altKey || e.shiftKey;
    if (e.code === "Space") {
      // Umschalt+Leertaste = Stop auch auf fokussierten Knöpfen (der Browser löste sonst deren Klick aus, z. B. ▶).
      if (e.shiftKey && !mod) {
        e.preventDefault();
        if (!e.repeat && !clockFollowing()) stopPlayback();
        return;
      }
      if (target?.closest(NATIVE_ACTIVATORS)) return;
      e.preventDefault();
      if (e.repeat || clockFollowing()) return;
      // Leertaste = Play/Pause.
      togglePlay();
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if ((e.key === "l" || e.key === "L") && !anyMod) {
      if (e.repeat || inputState.recording || clockFollowing()) return;
      project.loop.enabled = !project.loop.enabled;
    } else if ((e.key === "Delete" || e.key === "Backspace") && project.selectedId) {
      e.preventDefault();
      if (project.selectionCount > 1) project.removeRange();
      else project.remove(project.selectedId);
    } else if (e.key === "Enter" && !onControl && !project.selectedId) {
      // Gezeigter Vorschlag: nach dem Bezugsakkord einfügen, sonst anhängen.
      project.addDraft();
    } else if (e.key === "Escape") {
      project.select(null);
    }
  }
</script>

<svelte:window onkeydown={onKey} onkeyup={handleKeyUp} onblur={releaseKeys} oncontextmenu={onContextMenu} onfocusin={melodyFocusIn} />

<div class="app" bind:this={appEl} inert={dialogOpen} onfocusin={onAppFocusIn}>
  <Header />
  <Workbench />
</div>
<ExportDialog />
<ControllerDialog />
<LibraryDialog />
<RevoiceDialog />
<MigrationDialog />
<AboutDialog />
<Toasts />

<style>
  /* Werkbank: volle Fensterbreite und -höhe, die Bereiche scrollen intern. */
  .app {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3);
    height: 100vh;
    height: 100dvh;
    /* = kleinste Fenstergröße der Desktop-App (`min_inner_size` 720 × 560). Braucht der Inhalt mehr Höhe (Kopfleiste
       bricht um), scrollt die Seite – die Werkbank hält ihre Mindesthöhe (`STACK_MIN`). */
    min-height: 560px;
  }
  .app > :global(header) { flex: none; }
</style>
