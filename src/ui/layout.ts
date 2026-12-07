/**
 * Werkbank-Layout – reine Hilfen: Breitenstufe, Reiter je Stufe, Spaltenbreiten und Timeline-Höhe mit ihren Grenzen,
 * Tastatur der Trenner und Reiter.
 */

export type WidthTier = "wide" | "medium" | "narrow";

/** Reiter der Seitenleiste (`ui.sideTab`). */
export type SideTab = "suggest" | "reharm" | "modulate" | "melody";
export const SIDE_TABS: readonly SideTab[] = ["suggest", "reharm", "modulate", "melody"];

/** Reiter des Reiterbereichs in „mittel“/„schmal“. */
export type AreaTab = "palette" | "inspector" | SideTab;
/** Was sich der Reiterbereich je Stufe merkt: Palette, Inspektor oder die Seitenleiste (deren Reiter ist `ui.sideTab`). */
export type AreaGroup = "palette" | "inspector" | "side";

/** Sichtbare Bereiche (Ansicht). */
export interface ViewVisible {
  palette: boolean;
  side: boolean;
  pattern: boolean;
}

/** Ab dieser Fensterbreite drei Spalten (1440 × 900 breit, halber 2560er-Schirm = 1280 mittel). */
export const TIER_WIDE = 1400;
/** Ab dieser Breite Palette als Spalte neben der Mitte; darunter eine Spalte (≈ 900 px schmal). */
export const TIER_MEDIUM = 1000;

/** Breite der Trenner zwischen den Spalten bzw. zwischen Timeline und Inspektor (Griff-Fläche). */
export const SPLITTER_SIZE = 8;
export const PALETTE_MIN = 280;
export const PALETTE_MAX = 560;
export const SIDE_MIN = 280;
export const SIDE_MAX = 560;
/** Die Mitte (Transport, Timeline, Inspektor) wird nie schmaler. */
export const MIDDLE_MIN = 520;
export const COLUMN_DEFAULTS = { palette: 360, side: 340 } as const;

/** Mindesthöhe der Timeline (Kopf, Lineal, Melodiespur, Akkorde mit Fähnchen, Stimmführungslinien). */
export const TIMELINE_MIN = 280;
/**
 * Harte Untergrenze der Timeline-Höhe: reicht der Platz nicht für TIMELINE_MIN und den Bereich darunter (kleines
 * Fenster, Eingabe-Leiste offen), gibt die Timeline bis hierhin nach und scrollt intern.
 */
export const TIMELINE_FLOOR = 160;
/** Bis zu dieser Höhe haben Melodiespur und Akkorde ihr Grundmaß; darüber wachsen sie. */
export const TIMELINE_BASE = 290;
/** Unter der Timeline bleibt mindestens so viel Platz für Inspektor bzw. Reiterbereich. */
export const LOWER_MIN = 180;
/**
 * Mindesthöhe des Stapels aus Timeline, Trenner und Bereich darunter. Reicht das Fenster dafür nicht (kleines Fenster,
 * umbrechende Kopfleiste), scrollt die Seite statt Inspektor bzw. Reiterbereich abzuschneiden.
 */
export const STACK_MIN = TIMELINE_FLOOR + SPLITTER_SIZE + LOWER_MIN;
/** Ohne gemerkte Höhe bekommt die Timeline diesen Anteil des Platzes der Mitte. */
const TIMELINE_SHARE = 0.42;
const LANE_BASE = 64;
const LANE_GROW = 56;
/** Unter TIMELINE_BASE wird die Melodiespur bis hierhin niedriger, damit die Akkordblöcke ganz sichtbar bleiben. */
const LANE_MIN = 36;
const BLOCK_BASE = 52;
const BLOCK_GROW = 32;

/** Schritt der Trenner per Pfeiltaste (mit Umschalt größer). */
export const SPLITTER_STEP = 16;
export const SPLITTER_STEP_LARGE = 64;

export function widthTier(width: number): WidthTier {
  if (!(width >= TIER_MEDIUM)) return "narrow";
  return width >= TIER_WIDE ? "wide" : "medium";
}

/** Welche Bereiche stehen als eigene Spalte da? (breit: Palette und Seitenleiste, mittel: Palette, schmal: keine) */
export function showsColumn(tier: WidthTier, visible: ViewVisible): { palette: boolean; side: boolean } {
  return {
    palette: tier !== "narrow" && visible.palette,
    side: tier === "wide" && visible.side,
  };
}

/** Reiter des Reiterbereichs; ausgeblendete Bereiche haben keinen Reiter, „breit“ hat keinen Reiterbereich. */
export function areaTabs(tier: WidthTier, visible: ViewVisible): AreaTab[] {
  if (tier === "wide") return [];
  return [
    ...(tier === "narrow" && visible.palette ? (["palette"] as const) : []),
    "inspector",
    ...(visible.side ? SIDE_TABS : []),
  ];
}

export function areaGroupOf(tab: AreaTab): AreaGroup {
  return tab === "palette" || tab === "inspector" ? tab : "side";
}

/**
 * Angezeigter Reiter: die gemerkte Gruppe (bei der Seitenleiste deren Reiter `sideTab`), sonst der erste Reiter;
 * null ohne Reiter.
 */
export function selectedAreaTab(tabs: readonly AreaTab[], group: AreaGroup, sideTab: SideTab): AreaTab | null {
  const want: AreaTab = group === "side" ? sideTab : group;
  return tabs.includes(want) ? want : (tabs[0] ?? null);
}

/**
 * Reiter der Seitenleiste nach einer Auswahländerung: ein neu entstandener Bereich (≥ 2 Akkorde) wechselt auf
 * „Reharmonisieren“ – außer vom Reiter „Melodie“ (dort ist der Bereich der des Harmonisierens).
 */
export function sideTabAfterSelection(wasRange: boolean, isRange: boolean, tab: SideTab): SideTab {
  return isRange && !wasRange && tab !== "melody" ? "reharm" : tab;
}

/** Reiter per Tastatur (Pfeile im Kreis, Home/End); null = Taste gehört nicht dazu. */
export function tabKeyTarget<T>(tabs: readonly T[], current: T, key: string): T | null {
  if (!tabs.length) return null;
  const i = Math.max(0, tabs.indexOf(current));
  if (key === "ArrowRight") return tabs[(i + 1) % tabs.length];
  if (key === "ArrowLeft") return tabs[(i + tabs.length - 1) % tabs.length];
  if (key === "Home") return tabs[0];
  if (key === "End") return tabs[tabs.length - 1];
  return null;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const valid = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

/**
 * Breiten der Spalten bei verfügbarer Breite `width` (null = Bereich steht nicht als Spalte da): jede in ihren
 * Grenzen; reicht der Platz für die Mitte nicht, gibt erst die Seitenleiste, dann die Palette bis zum Minimum nach.
 */
export function fitColumns(width: number, palette: number | null, side: number | null): { palette: number | null; side: number | null } {
  let p = palette === null ? null : Math.round(clamp(valid(palette, COLUMN_DEFAULTS.palette), PALETTE_MIN, PALETTE_MAX));
  let s = side === null ? null : Math.round(clamp(valid(side, COLUMN_DEFAULTS.side), SIDE_MIN, SIDE_MAX));
  const splitters = (p === null ? 0 : SPLITTER_SIZE) + (s === null ? 0 : SPLITTER_SIZE);
  let over = (p ?? 0) + (s ?? 0) + splitters + MIDDLE_MIN - width;
  if (over > 0 && s !== null) {
    const give = Math.min(over, s - SIDE_MIN);
    s -= give;
    over -= give;
  }
  if (over > 0 && p !== null) p -= Math.min(over, p - PALETTE_MIN);
  return { palette: p, side: s };
}

/** Grenzen eines Spalten-Trenners; `other` = Breite der anderen Spalte (null = keine). */
export function columnLimits(width: number, which: "palette" | "side", other: number | null): { min: number; max: number } {
  const [min, max] = which === "palette" ? [PALETTE_MIN, PALETTE_MAX] : [SIDE_MIN, SIDE_MAX];
  const splitters = SPLITTER_SIZE * (other === null ? 1 : 2);
  const room = width - (other ?? 0) - splitters - MIDDLE_MIN;
  return { min, max: Math.max(min, Math.min(max, Math.floor(room))) };
}

/**
 * Grenzen der Timeline-Höhe bei `space` Pixeln für Timeline, Trenner und den Bereich darunter: unten bleibt LOWER_MIN;
 * wird es dafür zu eng, sinkt die Mindesthöhe der Timeline bis TIMELINE_FLOOR.
 */
export function timelineLimits(space: number): { min: number; max: number } {
  const room = Math.floor(valid(space, 0) - LOWER_MIN - SPLITTER_SIZE);
  const min = clamp(room, TIMELINE_FLOOR, TIMELINE_MIN);
  return { min, max: Math.max(min, room) };
}

/** Höhe der Timeline: die gemerkte (null = Vorgabe: Anteil des Platzes), in ihren Grenzen. */
export function timelineHeightFor(space: number, stored: number | null): number {
  const { min, max } = timelineLimits(space);
  const want = stored === null || !Number.isFinite(stored) ? Math.round(space * TIMELINE_SHARE) : Math.round(stored);
  return clamp(want, min, max);
}

/**
 * Höhen von Melodiespur und Akkordblöcken: bei TIMELINE_BASE das Grundmaß, darüber wachsen beide begrenzt; darunter
 * wird nur die Melodiespur niedriger (bis LANE_MIN), die Akkordblöcke bleiben ganz sichtbar (bei 720 × 560 wären sie
 * sonst halb abgeschnitten).
 */
export function timelineRows(height: number): { lane: number; block: number } {
  const h = valid(height, 0);
  const extra = Math.max(0, h - TIMELINE_BASE);
  const deficit = Math.max(0, TIMELINE_BASE - h);
  return {
    lane: LANE_BASE + Math.min(LANE_GROW, Math.floor(extra * 0.6)) - Math.min(LANE_BASE - LANE_MIN, Math.floor(deficit * 0.3)),
    block: BLOCK_BASE + Math.min(BLOCK_GROW, Math.floor(extra * 0.4)),
  };
}

/**
 * Trenner per Tastatur: Pfeile in Richtung der Trennlinie (senkrechter Trenner ←/→, waagrechter ↑/↓), Umschalt =
 * großer Schritt, Home/End an die Grenzen; `invert` für einen Bereich rechts des Trenners (← verbreitert ihn).
 * null = Taste gehört nicht dazu.
 */
export function splitterKey(
  key: string, shift: boolean, value: number, limits: { min: number; max: number },
  orientation: "vertical" | "horizontal", invert = false,
): number | null {
  if (key === "Home") return limits.min;
  if (key === "End") return limits.max;
  const [less, more] = orientation === "vertical" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  if (key !== less && key !== more) return null;
  const dir = (key === more ? 1 : -1) * (invert ? -1 : 1);
  return clamp(value + dir * (shift ? SPLITTER_STEP_LARGE : SPLITTER_STEP), limits.min, limits.max);
}
