// Leadsheet über den Druckdialog: eigener Container außerhalb des App-Baums, warten bis VexFlow geladen und alles
// gezeichnet ist, dann window.print(); afterprint räumt auf. Fällt afterprint aus, ersetzt das nächste Öffnen den alten
// Container. Während des Drucks trägt das Dokument den Projektnamen als Titel (Vorschlag für den PDF-Dateinamen).
import { mount, unmount } from "svelte";
import type { InstrumentId } from "../fretboard";
import { t } from "../i18n/locale.svelte";
import { exportBusy, exportItems, exportKey, exportMeter, prepareForPrint, recordingBusy, type ExportRange } from "../services.svelte";
import { project } from "../store/project.svelte";
import type { TimelineItem } from "../store/progression";
import { chordKey, displayChord } from "../theory";
import { hasMelody } from "../notation/melodyLayout";
import { leadsheetNotation, type LeadsheetNotation } from "./uiSettings";
import LeadsheetPage, { type LeadsheetData } from "./LeadsheetPage.svelte";
import { uiSettings } from "./uiSettings.svelte";
import { showToast } from "./toast.svelte";
import { ui } from "./uiState.svelte";
import { loadVexFlow } from "./vexflow";

const ROOT_ID = "print-root";
const OPEN_CLASS = "leadsheet-open";

let current: {
  root: HTMLElement;
  app: ReturnType<typeof mount>;
  onKey: (e: KeyboardEvent) => void;
  /** Dokumenttitel vor dem Druck (wiederherstellen); null = nicht geändert. */
  title: string | null;
} | null = null;
/** Ein Leadsheet wird gerade vorbereitet (Export-Dialog und Dev-Weg teilen die Sperre). */
let opening = false;

/** Entfernt die Druckseite (auch einen verwaisten Container eines früheren Aufrufs). */
export function closeLeadsheet(): void {
  const c = current;
  current = null;
  ui.printing = false;
  if (c) {
    window.removeEventListener("keydown", c.onKey, true);
    void unmount(c.app);
    if (c.title !== null) document.title = c.title;
  }
  document.getElementById(ROOT_ID)?.remove();
  document.documentElement.classList.remove(OPEN_CLASS);
}

/** Gemerkte Griffe der vorkommenden Akkorde, jetzt aufgelöst (Akkordschlüssel → Griff-Text). */
function storedGrips(items: readonly TimelineItem[], instrument: InstrumentId | "none"): Map<string, string> {
  const out = new Map<string, string>();
  if (instrument === "none") return out;
  for (const item of items) {
    if (!item.chord) continue;
    const grip = project.gripFor(item.chord, instrument);
    if (grip) out.set(chordKey(displayChord(item.chord)), grip);
  }
  return out;
}

/**
 * Stand beim Öffnen – echter Schnappschuss, auch der gemerkten Griffe sowie der Tonart- und Taktartwechsel (an den
 * Akkorden; `key`/`meter` = Tonart bzw. Taktart am Bereichsanfang); spätere Änderungen wirken nicht.
 */
function snapshot(range: ExportRange, notation?: LeadsheetNotation): LeadsheetData {
  const items = exportItems(range);
  // Leadsheet-Art: mit Melodie im Bereich die gemerkte Wahl dafür (Vorgabe „mit Melodie“)
  const settings = { ...uiSettings.leadsheet, notation: notation ?? leadsheetNotation(uiSettings.leadsheet, hasMelody(items)) };
  return {
    title: leadsheetTitle(project.name),
    key: exportKey(range),
    bpm: project.bpm,
    meter: exportMeter(range),
    items,
    settings,
    leftHanded: uiSettings.leftHanded,
    grips: storedGrips(items, settings.grips),
  };
}

/** Titel der Druckseite (auch Dokumenttitel während des Drucks): Projektname bzw. Ersatzname. */
function leadsheetTitle(name: string): string {
  return name.trim() || t("export.fallbackName");
}

/**
 * Baut die Druckseite für den Bereich und öffnet den Druckdialog (`mode: "print"`) bzw. zeigt sie als Overlay
 * (`"preview"`, nur zur Prüfung im Dev-Modus; Esc oder × schließt). Wirft bei Ladefehlern (VexFlow), Fehlern
 * beim Zeichnen oder wenn window.print() wirft; dann ist nichts mehr im Dokument. Wirkungslos, solange schon ein Leadsheet vorbereitet wird, und
 * während WAV-Export bzw. Aufnahme (Hinweis).
 */
export async function openLeadsheet(range: ExportRange, mode: "print" | "preview" = "print", notation?: LeadsheetNotation): Promise<void> {
  // Druckdialog der Desktop-App noch offen: die Druckseite darf nicht unter ihm verschwinden.
  if (opening || ui.printing || exportBusy() || recordingBusy()) return;
  opening = true;
  try {
    await prepare(range, mode, notation);
  } finally {
    opening = false;
  }
}

async function prepare(range: ExportRange, mode: "print" | "preview", notation?: LeadsheetNotation): Promise<void> {
  const data = snapshot(range, notation);
  if (!data.items.length) {
    showToast(t("export.nothing"), "error");
    return;
  }
  const vf = await loadVexFlow();
  closeLeadsheet();
  const root = document.createElement("div");
  root.id = ROOT_ID;
  if (mode === "preview") root.classList.add("preview");
  // Auf dem Bildschirm unsichtbar (außerhalb des Sichtbereichs) – auch für Screenreader.
  else root.setAttribute("aria-hidden", "true");
  document.body.append(root);
  document.documentElement.classList.add(OPEN_CLASS);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closeLeadsheet();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const app = mount(LeadsheetPage, {
        target: root,
        props: { vf, data, preview: mode === "preview", onReady: resolve, onError: reject, onClose: closeLeadsheet },
      });
      current = { root, app, onKey, title: null };
    });
    await document.fonts.ready;
  } catch (err) {
    closeLeadsheet();
    throw err;
  }
  if (current?.root !== root) return; // inzwischen geschlossen bzw. ersetzt
  if (mode === "preview") {
    window.addEventListener("keydown", onKey, true);
    return;
  }
  current.title = document.title;
  document.title = data.title;
  window.addEventListener("afterprint", closeLeadsheet, { once: true });
  // Der Druckdialog blockiert den Hauptthread (keine Tone-Callbacks, keine Note-Offs): vorher Live-Spiel lösen,
  // Wiedergabe anhalten, Vorhören beenden.
  prepareForPrint();
  let result: unknown;
  try {
    result = window.print();
  } catch (err) {
    window.removeEventListener("afterprint", closeLeadsheet);
    closeLeadsheet();
    throw err;
  }
  // Desktop-App (macOS): Tauri ersetzt window.print() durch einen Befehl, der den Druckdialog als Fenster-Sheet
  // öffnet – ohne zu blockieren und ohne afterprint. Die Seite muss stehen bleiben, bis der Dialog zu ist; aufgeräumt
  // wird bei der nächsten Bedienung der App (Klick/Taste erreichen die Seite erst nach dem Schließen des Sheets).
  if (result instanceof Promise) {
    // Kein afterprint: der Listener bliebe sonst hängen und schlösse eine spätere Druckseite.
    window.removeEventListener("afterprint", closeLeadsheet);
    ui.printing = true;
    const cleanup = () => {
      window.removeEventListener("pointerdown", cleanup, true);
      window.removeEventListener("keydown", cleanup, true);
      if (current?.root === root) closeLeadsheet();
    };
    result.then(
      () => {
        window.addEventListener("pointerdown", cleanup, true);
        window.addEventListener("keydown", cleanup, true);
      },
      (err: unknown) => {
        console.error("Leadsheet: Druck fehlgeschlagen", err);
        cleanup();
        showToast(t("export.leadsheet.failed"), "error");
      },
    );
  }
}

// Browser-Prüfung ohne Druckdialog: window.leadsheetPreview("all" | "loop", art?) zeigt die Druckseite als Overlay;
// art = "melody" | "slashes" | "voicings" (ohne Angabe wie der Export-Dialog).
if (import.meta.env.DEV && typeof window !== "undefined") {
  Object.assign(window, {
    leadsheetPreview: (range: ExportRange = "all", notation?: LeadsheetNotation) => openLeadsheet(range, "preview", notation),
    closeLeadsheet,
  });
}
