import type { HarmonyRhythm } from "../store/harmonize";
import { project } from "../store/project.svelte";
import type { HarmonyVariant, Key } from "../theory";
import type { SideTab } from "./layout";
import type { FlagWindowState } from "./timelineMarks";
import { setViewVisible, uiSettings } from "./uiSettings.svelte";

/**
 * Fenster der Timeline samt Eingaben (höchstens eines offen): das Fähnchen-Fenster am Akkord itemId mit den Reitern
 * Tonart („Tonart ab hier …“) und Taktart („Taktart ab hier …“; Taktart in Normalform) bzw. „Auswahl transponieren …“.
 * Beide sind Fenster des gemeinsamen Bauteils (`Popover.svelte`) in der App – sie zählen in `ui.popovers`, nicht in
 * `anyDialogOpen`.
 */
export type KeyDialog = FlagWindowState | { kind: "transpose"; semis: number };

/** Sichtbarkeit von Panels und Dialogen (nicht Teil des Projekts). */
export const ui = $state({
  exportOpen: false,
  libraryOpen: false,
  controllerOpen: false,
  /** Druckdialog der Desktop-App offen (Fenster-Sheet, bis zur nächsten Bedienung; Menü „Drucken“ gesperrt). */
  printing: false,
  libraryTab: "templates" as "templates" | "generator",
  paletteView: "grid" as "grid" | "circle",
  /** Reiter der Seitenleiste (Startwert aus den Geräte-Einstellungen; die Werkbank merkt ihn dort). */
  sideTab: uiSettings.view.sideTab as SideTab,
  /**
   * Zähler „Seitenleiste zeigen“: eine Aktion, die gezielt einen Reiter der Seitenleiste öffnet (z. B. „Modulieren
   * nach …“ im Quintenzirkel), erhöht ihn über `revealSideTab`; der Reiterbereich in „mittel“/„schmal“ wechselt dann
   * auf die Seitenleiste. Ein automatischer Wechsel (Bereich gewählt → „Reharmonisieren“) erhöht ihn nicht.
   */
  sideReveal: 0,
  /**
   * Offene Fenster des gemeinsamen Bauteils (`Popover.svelte`). Sie zählen nicht zu `anyDialogOpen` (das macht die App
   * inert – ein Popover in der App wäre dann unbedienbar), sperren aber die Menüleiste der Desktop-App
   * (`menuState().popover`); App-Kürzel fängt das Popover selbst ab.
   */
  popovers: 0,
  showAllSurprising: false,
  /**
   * Zieltonart des Modulations-Helfers samt der Tonart, für die sie gewählt wurde; gilt nur, solange diese die
   * aktuelle Tonart ist (sonst bzw. bei null: Dominanttonart der aktuellen Tonart).
   */
  modulateTarget: null as { key: Key; forKey: Key } | null,
  keyDialog: null as KeyDialog | null,
  /** Dialog „Neu führen“ mit Vergleich. */
  revoiceOpen: false,
  /**
   * Rückfrage „Auf neue Stimmführung umstellen …“ von Hand geöffnet (Kopfleiste); nach dem Laden eines alten Projekts
   * öffnet sie `project.migrationPending`.
   */
  migrateOpen: false,
  /** Dialog „Über Chordweave“ (Version, Lizenz, Fremd-Lizenzen, Klangquellen). */
  aboutOpen: false,
  /** Reiter „Melodie“: Akkordwechsel und „Festgenagelte Akkorde behalten“ (Vorgabe an). */
  harmonizeRhythm: "bar" as HarmonyRhythm,
  harmonizeKeepPinned: true,
  /**
   * Neu würfeln je Stufe samt dem Schlüssel (Bereich, Akkordwechsel, Schalter), für den die Würfe gelten – hier statt
   * im Reiter, damit ein Wechsel der Breitenstufe (Reiter wird neu eingehängt) sie nicht verwirft. Der Reiter setzt sie
   * zurück, wenn sich der Schlüssel ändert.
   */
  harmonizeSeeds: noHarmonizeSeeds(),
  harmonizeSeedsFor: "",
});

/** Keine Würfe (Ausgangslage jeder Stufe). */
export function noHarmonizeSeeds(): Record<HarmonyVariant, number> {
  return { plain: 0, color: 0, rock: 0, jazz: 0, surprise: 0 };
}

/**
 * Öffnet einen Reiter der Seitenleiste gezielt (in „mittel“/„schmal“ wechselt der Reiterbereich dorthin); eine
 * ausgeblendete Seitenleiste wird eingeblendet (sonst bliebe die Aktion ohne sichtbare Wirkung).
 */
export function revealSideTab(tab: SideTab): void {
  setViewVisible("side", true);
  ui.sideTab = tab;
  ui.sideReveal++;
}

/** Ist ein Popover offen? */
export function popoverOpen(): boolean {
  return ui.popovers > 0;
}

/** Ist die Rückfrage zur Umstellung offen? (nur in der alten Darstellung) */
export function migrationOpen(): boolean {
  return project.legacyVoicing && (project.migrationPending || ui.migrateOpen);
}

/**
 * Ist der Dialog „Neu führen“ sichtbar? Nur mit Stil und Akkorden (wie `project.revoicePlan`) – wird die Folge leer
 * bzw. der Stil „Aus“, während er offen ist (Controller-Aktion), sperrt er nicht unsichtbar weiter.
 */
export function revoiceShown(): boolean {
  return ui.revoiceOpen && !!project.leadStyle && project.items.length > 0;
}

/** Irgendein Dialog offen (App inert, Tastatur-Kürzel und Menüleiste gesperrt). */
export function anyDialogOpen(): boolean {
  // Fähnchen-Fenster und „Auswahl transponieren …“ (`ui.keyDialog`) sind Fenster in der App (`ui.popovers`).
  return ui.libraryOpen || ui.exportOpen || ui.controllerOpen || ui.aboutOpen || revoiceShown() || migrationOpen();
}
