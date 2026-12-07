import { setLocale } from "../i18n/locale.svelte";
import type { Locale } from "../i18n/types";
import {
  UI_STORAGE_KEY, parseUiSettings, resolveTheme,
  type InspectorView, type LeadsheetSettings, type RecordKind, type TextExportSettings, type ThemeSetting, type UiSettings, type ViewSettings,
} from "./uiSettings";
import type { AreaGroup, SideTab, WidthTier } from "./layout";
import type { ZoomStep } from "./timelineZoom";
import type { ViewArea } from "./view";
import { ViewToggleGuard } from "./viewGuard";

export const uiSettings = $state<UiSettings>(parseUiSettings(null, ["de"]));

let media: MediaQueryList | null = null;

function prefersDark(): boolean | null {
  return media ? media.matches : null;
}

function applyTheme(): void {
  const theme = resolveTheme(uiSettings.theme, prefersDark());
  document.documentElement.dataset.theme = theme;
}

function save(): void {
  try {
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(uiSettings));
  } catch {
    // Speicher gesperrt oder voll: Einstellung gilt nur für diese Sitzung.
  }
}

/** Beim Start vor allen anderen Modulen aufrufen (über `uiSettingsInit.ts`, erster Import in `main.ts`). */
export function initUiSettings(): void {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(UI_STORAGE_KEY);
  } catch {
    raw = null;
  }
  Object.assign(uiSettings, parseUiSettings(raw, typeof navigator !== "undefined" ? navigator.languages ?? [] : []));
  try {
    media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", () => {
      if (uiSettings.theme === "auto") applyTheme();
    });
  } catch {
    media = null;
  }
  setLocale(uiSettings.locale);
  applyTheme();
}

export function setLocaleSetting(locale: Locale): void {
  uiSettings.locale = locale;
  setLocale(locale);
  save();
}

export function setThemeSetting(theme: ThemeSetting): void {
  uiSettings.theme = theme;
  applyTheme();
  save();
}

export function setInspectorView(view: InspectorView): void {
  uiSettings.inspectorView = view;
  save();
}

export function setLeftHanded(value: boolean): void {
  uiSettings.leftHanded = value;
  save();
}

/** Umschalter Akkorde | Melodie am ●-Knopf (je Gerät gemerkt; während einer Aufnahme sperrt die Oberfläche ihn). */
export function setRecordKind(kind: RecordKind): void {
  if (uiSettings.recordKind === kind) return;
  uiSettings.recordKind = kind;
  save();
}

export function setLeadsheetSettings(change: Partial<LeadsheetSettings>): void {
  uiSettings.leadsheet = { ...uiSettings.leadsheet, ...change };
  save();
}

export function setTextExportSettings(change: Partial<TextExportSettings>): void {
  uiSettings.textExport = { ...uiSettings.textExport, ...change };
  save();
}

// Ansicht der Werkbank --------------------------------------------------------------------------------------------

export function setViewVisible(area: ViewArea, visible: boolean): void {
  if (uiSettings.view[area] === visible) return;
  uiSettings.view[area] = visible;
  save();
}

const toggleGuard = new ViewToggleGuard();

/**
 * Bereich ein-/ausblenden (Kürzel, Menü „Darstellung“). Ein zweiter Aufruf desselben Bereichs innerhalb von 150 ms gilt
 * nicht (Menü und Seite könnten unter Windows dasselbe Kürzel fangen); false = nicht umgeschaltet.
 */
export function toggleViewArea(area: ViewArea, now: number = Date.now()): boolean {
  if (!toggleGuard.accept(area, now)) return false;
  setViewVisible(area, !uiSettings.view[area]);
  return true;
}

export function setPatternExpanded(expanded: boolean): void {
  uiSettings.view.patternExpanded = expanded;
  save();
}

/** Maß eines Trenners merken (beim Loslassen bzw. per Tastatur; null = Standard). */
export function setViewSize(field: "paletteWidth" | "sideWidth" | "timelineHeight", value: number | null): void {
  uiSettings.view[field] = value === null ? null : Math.round(value);
  save();
}

/** Zuletzt gewählter Reiter je Stufe („breit“ hat keinen Reiterbereich). */
export function setAreaGroup(tier: Exclude<WidthTier, "wide">, group: AreaGroup): void {
  const tabs: ViewSettings["tabs"] = { ...uiSettings.view.tabs };
  if (tier === "narrow") tabs.narrow = group;
  else if (group !== "palette") tabs.medium = group;
  else return;
  if (tabs.medium === uiSettings.view.tabs.medium && tabs.narrow === uiSettings.view.tabs.narrow) return;
  uiSettings.view.tabs = tabs;
  save();
}

/** Reiter der Seitenleiste merken (Quelle bleibt `ui.sideTab`; die Werkbank spiegelt ihn hierher). */
export function setSideTabSetting(tab: SideTab): void {
  if (uiSettings.view.sideTab === tab) return;
  uiSettings.view.sideTab = tab;
  save();
}

/** Zoom der Timeline auf eine feste Stufe (− / + / Mausrad); beendet „Einpassen“. */
export function setTimelineZoom(zoom: ZoomStep): void {
  if (uiSettings.view.zoom === zoom && !uiSettings.view.zoomFit) return;
  uiSettings.view.zoom = zoom;
  uiSettings.view.zoomFit = false;
  save();
}

/** „Einpassen“ ein/aus (die feste Stufe bleibt gemerkt). */
export function setTimelineZoomFit(on: boolean): void {
  if (uiSettings.view.zoomFit === on) return;
  uiSettings.view.zoomFit = on;
  save();
}
