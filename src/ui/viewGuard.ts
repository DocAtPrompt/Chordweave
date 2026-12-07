/**
 * Schutz gegen doppeltes Umschalten der Ansicht – rein und ohne Importe: `uiSettings.svelte.ts` lädt ihn, und das lädt
 * `uiSettingsInit` als ersten Import der App (über `view.ts` kam sonst `input/keys` samt Theorie vor dem Setzen der
 * Sprache mit).
 */
import type { ViewArea } from "./view";

/** Abstand, innerhalb dessen ein zweites Umschalten desselben Bereichs nicht gilt. */
export const VIEW_TOGGLE_GUARD_MS = 150;

/**
 * Schutz gegen doppeltes Umschalten: unter Windows (ungeprüft) könnten Menü und Seite dasselbe Kürzel fangen – der
 * Bereich ginge auf und gleich wieder zu. Ein zweiter Aufruf desselben Bereichs innerhalb von VIEW_TOGGLE_GUARD_MS nach
 * dem letzten angenommenen gilt nicht; `now` in Millisekunden (injizierbar für Tests).
 */
export class ViewToggleGuard {
  private readonly last = new Map<ViewArea, number>();

  constructor(private readonly ms = VIEW_TOGGLE_GUARD_MS) {}

  accept(area: ViewArea, now: number): boolean {
    const prev = this.last.get(area);
    if (prev !== undefined && now - prev < this.ms) return false;
    this.last.set(area, now);
    return true;
  }
}

/**
 * Zeitfenster, in dem die nächste Aktion des Menüs „Darstellung“ als Kürzel aus einem Feld gilt – großzügig, weil das
 * Menü-Ereignis erst nach WebKit, AppKit und Rust als eigene Aufgabe ankommt (unter Last bzw. hinter einer langen
 * Rechnung deutlich später).
 */
export const FIELD_KEY_MS = 1000;

/**
 * Ansichts-Kürzel aus einem Feld: Das Menü der Desktop-App unterscheidet Kürzel und Mausklick nicht. Die Seite sieht
 * das Kürzel zuerst (WKWebView, gemessen mit echten NSEvents); kam es aus einem Text-/Zahlenfeld bzw. einer
 * Auswahlliste, lässt sie es ohne `preventDefault` durch und setzt eine Marke – das Menü verbraucht sie mit der
 * nächsten Aktion innerhalb von FIELD_KEY_MS und lehnt diese ab. Ein Mausklick ins Menü bei fokussiertem Feld wirkt.
 * `now` in Millisekunden (injizierbar für Tests).
 */
export class FieldKeyStamp {
  private at = -Infinity;

  mark(now: number): void {
    this.at = now;
  }

  /** Galt die gerade eingetroffene Menü-Aktion einem Kürzel aus einem Feld? Verbraucht die Marke. */
  consume(now: number): boolean {
    const hit = now - this.at < FIELD_KEY_MS;
    this.at = -Infinity;
    return hit;
  }
}

/** Gemeinsamer Stempel von Seite (`App.svelte`) und Menü (`desktop.svelte.ts`). */
export const fieldViewKeys = new FieldKeyStamp();
