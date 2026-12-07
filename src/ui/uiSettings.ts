import type { Locale } from "../i18n/types";
import { SIDE_TABS, type SideTab } from "./layout";
import { DEFAULT_ZOOM, isZoomStep, type ZoomStep } from "./timelineZoom";

export type ThemeSetting = "auto" | "light" | "dark";
export type Theme = "light" | "dark";

export type InspectorView = "staff" | "guitar" | "ukulele";
/** Leadsheet-Art: mit Melodie, Schrägstriche, Voicings ausnotiert. */
export type LeadsheetNotation = "melody" | "slashes" | "voicings";
export type LeadsheetGrips = "none" | "guitar" | "ukulele";
export type TextExportFormat = "bars" | "barsRoman" | "list" | "chordpro";
/** Art der Aufnahme am ●-Knopf der Transportzeile. */
export type RecordKind = "chords" | "melody";
export const RECORD_KINDS: readonly RecordKind[] = ["chords", "melody"];

export interface LeadsheetSettings {
  /** Art bei Bereichen ohne Melodie (Schrägstriche bzw. Voicings; „mit Melodie“ gilt dort als Schrägstriche). */
  notation: LeadsheetNotation;
  /** Art bei Bereichen mit Melodie (Vorgabe „mit Melodie“; eigene Wahl wird gemerkt). */
  melodyNotation: LeadsheetNotation;
  analysis: boolean;
  grips: LeadsheetGrips;
}

export interface TextExportSettings {
  format: TextExportFormat;
  ascii: boolean;
}

/**
 * Ansicht der Werkbank, je Gerät: sichtbare Bereiche, Pattern-Editor ausgeklappt, Maße der Trenner (null = Standard),
 * zuletzt gewählter Reiter je Stufe und Reiter der Seitenleiste.
 */
export interface ViewSettings {
  palette: boolean;
  side: boolean;
  pattern: boolean;
  patternExpanded: boolean;
  paletteWidth: number | null;
  sideWidth: number | null;
  timelineHeight: number | null;
  /** Reiterbereich: in „mittel“ Inspektor oder Seitenleiste, in „schmal“ zusätzlich die Palette. */
  tabs: { medium: "inspector" | "side"; narrow: "palette" | "inspector" | "side" };
  sideTab: SideTab;
  /** Zoom der Timeline in px je Viertel. */
  zoom: ZoomStep;
  /** „Einpassen“: ganze Folge in der sichtbaren Breite (bis − / + / Mausrad wieder eine feste Stufe wählen). */
  zoomFit: boolean;
}

export const DEFAULT_VIEW: ViewSettings = {
  palette: true,
  side: true,
  pattern: true,
  patternExpanded: false,
  paletteWidth: null,
  sideWidth: null,
  timelineHeight: null,
  tabs: { medium: "inspector", narrow: "palette" },
  sideTab: "suggest",
  zoom: DEFAULT_ZOOM,
  zoomFit: false,
};

export interface UiSettings {
  locale: Locale;
  theme: ThemeSetting;
  /** Zweite Darstellung im Inspektor neben der Klaviatur. */
  inspectorView: InspectorView;
  /** Griffbilder gespiegelt (Inspektor und Leadsheet). */
  leftHanded: boolean;
  leadsheet: LeadsheetSettings;
  textExport: TextExportSettings;
  view: ViewSettings;
  /** Stellung des Umschalters Akkorde | Melodie am ●-Knopf (Vorgabe Akkorde). */
  recordKind: RecordKind;
}

export const INSPECTOR_VIEWS: readonly InspectorView[] = ["staff", "guitar", "ukulele"];
export const LEADSHEET_NOTATIONS: readonly LeadsheetNotation[] = ["melody", "slashes", "voicings"];

/**
 * Leadsheet-Art für einen Bereich: mit Melodie die gemerkte Wahl für Melodie-Bereiche (Vorgabe „mit Melodie“), ohne
 * Melodie die für Bereiche ohne (dort nie „mit Melodie“).
 */
export function leadsheetNotation(s: Pick<LeadsheetSettings, "notation" | "melodyNotation">, melody: boolean): LeadsheetNotation {
  if (melody) return s.melodyNotation;
  return s.notation === "melody" ? "slashes" : s.notation;
}

/** Wählbare Leadsheet-Arten für einen Bereich („mit Melodie“ nur, wenn er eine Melodie enthält). */
export function leadsheetNotations(melody: boolean): readonly LeadsheetNotation[] {
  return melody ? LEADSHEET_NOTATIONS : LEADSHEET_NOTATIONS.filter((n) => n !== "melody");
}
export const LEADSHEET_GRIPS: readonly LeadsheetGrips[] = ["none", "guitar", "ukulele"];
export const TEXT_EXPORT_FORMATS: readonly TextExportFormat[] = ["bars", "barsRoman", "list", "chordpro"];

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
/** Gemerktes Maß in Pixeln (gerundet); fehlend, kein Zahlwert oder außerhalb grober Grenzen → null (Standard). */
function size(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null;
}

function parseView(v: unknown): ViewSettings {
  const o = asObj(v);
  const tabs = asObj(o.tabs);
  const d = DEFAULT_VIEW;
  return {
    palette: flag(o.palette, d.palette),
    side: flag(o.side, d.side),
    pattern: flag(o.pattern, d.pattern),
    patternExpanded: flag(o.patternExpanded, d.patternExpanded),
    paletteWidth: size(o.paletteWidth, 100, 2000),
    sideWidth: size(o.sideWidth, 100, 2000),
    timelineHeight: size(o.timelineHeight, 100, 4000),
    tabs: {
      medium: pick(tabs.medium, ["inspector", "side"] as const, d.tabs.medium),
      narrow: pick(tabs.narrow, ["palette", "inspector", "side"] as const, d.tabs.narrow),
    },
    sideTab: pick(o.sideTab, SIDE_TABS, d.sideTab),
    zoom: isZoomStep(o.zoom) ? o.zoom : d.zoom,
    zoomFit: flag(o.zoomFit, d.zoomFit),
  };
}

/** Gerätebezogene Anzeige-Einstellungen (Präfix bleibt aus Kompatibilitätsgründen beim alten Namen). */
export const UI_STORAGE_KEY = "chord-progressions:ui";

/** Deutsch, wenn die erste Systemsprache Deutsch ist, sonst Englisch. */
export function defaultLocale(languages: readonly string[]): Locale {
  return /^de(?:-|$)/i.test(languages[0] ?? "") ? "de" : "en";
}

/** Gespeicherte Einstellungen; ungültige Felder fallen einzeln auf den Standard zurück. */
export function parseUiSettings(raw: string | null, languages: readonly string[]): UiSettings {
  let o: Obj = {};
  try {
    o = asObj(raw ? JSON.parse(raw) : null);
  } catch {
    // unlesbar → Standards
  }
  const ls = asObj(o.leadsheet);
  const tx = asObj(o.textExport);
  return {
    locale: o.locale === "de" || o.locale === "en" ? o.locale : defaultLocale(languages),
    theme: o.theme === "light" || o.theme === "dark" || o.theme === "auto" ? o.theme : "auto",
    inspectorView: pick(o.inspectorView, INSPECTOR_VIEWS, "staff"),
    leftHanded: flag(o.leftHanded, false),
    leadsheet: {
      notation: pick(ls.notation, LEADSHEET_NOTATIONS.filter((n) => n !== "melody"), "slashes"),
      melodyNotation: pick(ls.melodyNotation, LEADSHEET_NOTATIONS, "melody"),
      analysis: flag(ls.analysis, true),
      grips: pick(ls.grips, LEADSHEET_GRIPS, "none"),
    },
    textExport: {
      format: pick(tx.format, TEXT_EXPORT_FORMATS, "bars"),
      ascii: flag(tx.ascii, false),
    },
    view: parseView(o.view),
    recordKind: pick(o.recordKind, RECORD_KINDS, "chords"),
  };
}

/** Tatsächliches Theme; `prefersDark` null = System unbekannt (dann dunkel). */
export function resolveTheme(setting: ThemeSetting, prefersDark: boolean | null): Theme {
  if (setting !== "auto") return setting;
  return prefersDark === false ? "light" : "dark";
}
