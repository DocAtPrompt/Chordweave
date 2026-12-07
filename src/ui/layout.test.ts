import { describe, expect, it } from "vitest";
import {
  COLUMN_DEFAULTS, MIDDLE_MIN, PALETTE_MAX, PALETTE_MIN, SIDE_MAX, SIDE_MIN, SPLITTER_SIZE, TIER_MEDIUM, TIER_WIDE,
  TIMELINE_BASE, TIMELINE_FLOOR, TIMELINE_MIN, LOWER_MIN, areaGroupOf, areaTabs, columnLimits, fitColumns, selectedAreaTab, showsColumn,
  sideTabAfterSelection, splitterKey, tabKeyTarget, timelineLimits, timelineHeightFor, timelineRows, widthTier,
  type AreaTab,
} from "./layout";

const ALL = { palette: true, side: true, pattern: true };

describe("Breitenstufe", () => {
  it("breit ab TIER_WIDE, mittel ab TIER_MEDIUM, sonst schmal", () => {
    expect(widthTier(2560)).toBe("wide");
    expect(widthTier(1440)).toBe("wide");
    expect(widthTier(TIER_WIDE)).toBe("wide");
    expect(widthTier(TIER_WIDE - 1)).toBe("medium");
    expect(widthTier(1280)).toBe("medium");
    expect(widthTier(TIER_MEDIUM)).toBe("medium");
    expect(widthTier(TIER_MEDIUM - 1)).toBe("narrow");
    expect(widthTier(900)).toBe("narrow");
    expect(widthTier(320)).toBe("narrow");
  });
  it("Unsinn gilt als schmal", () => {
    expect(widthTier(Number.NaN)).toBe("narrow");
    expect(widthTier(-5)).toBe("narrow");
  });
  it("Richtwerte: 1440 und 2560 breit, 1280 (halber 2560er-Schirm) mittel, ≈ 900 schmal", () => {
    expect([1440, 1280, 900].map(widthTier)).toEqual(["wide", "medium", "narrow"]);
  });
});

describe("Spalten je Stufe", () => {
  it("breit: Palette und Seitenleiste als Spalte, wenn sichtbar", () => {
    expect(showsColumn("wide", ALL)).toEqual({ palette: true, side: true });
    expect(showsColumn("wide", { ...ALL, side: false })).toEqual({ palette: true, side: false });
    expect(showsColumn("wide", { ...ALL, palette: false })).toEqual({ palette: false, side: true });
  });
  it("mittel: nur die Palette als Spalte; schmal: keine", () => {
    expect(showsColumn("medium", ALL)).toEqual({ palette: true, side: false });
    expect(showsColumn("medium", { ...ALL, palette: false })).toEqual({ palette: false, side: false });
    expect(showsColumn("narrow", ALL)).toEqual({ palette: false, side: false });
  });
});

describe("Reiter je Stufe", () => {
  it("breit: kein Reiterbereich", () => {
    expect(areaTabs("wide", ALL)).toEqual([]);
  });
  it("mittel: Inspektor · Vorschläge · Reharm. · Modulieren · Melodie", () => {
    expect(areaTabs("medium", ALL)).toEqual(["inspector", "suggest", "reharm", "modulate", "melody"]);
  });
  it("schmal: zusätzlich die Palette vorn", () => {
    expect(areaTabs("narrow", ALL)).toEqual(["palette", "inspector", "suggest", "reharm", "modulate", "melody"]);
  });
  it("ausgeblendete Bereiche haben keinen Reiter", () => {
    expect(areaTabs("medium", { ...ALL, side: false })).toEqual(["inspector"]);
    expect(areaTabs("narrow", { ...ALL, palette: false })).toEqual(["inspector", "suggest", "reharm", "modulate", "melody"]);
    expect(areaTabs("narrow", { palette: false, side: false, pattern: false })).toEqual(["inspector"]);
    // In „mittel“ ist die Palette eine Spalte – ausgeblendet ändert sie die Reiter nicht.
    expect(areaTabs("medium", { ...ALL, palette: false })).toEqual(areaTabs("medium", ALL));
  });
});

describe("Gewählter Reiter", () => {
  it("Gruppe eines Reiters", () => {
    expect(areaGroupOf("palette")).toBe("palette");
    expect(areaGroupOf("inspector")).toBe("inspector");
    for (const t of ["suggest", "reharm", "modulate", "melody"] as const) expect(areaGroupOf(t)).toBe("side");
  });
  it("Seitenleiste: der Reiter aus ui.sideTab", () => {
    const tabs = areaTabs("medium", ALL);
    expect(selectedAreaTab(tabs, "side", "melody")).toBe("melody");
    expect(selectedAreaTab(tabs, "inspector", "melody")).toBe("inspector");
  });
  it("Rückfall auf den ersten Reiter, wenn der gemerkte fehlt", () => {
    expect(selectedAreaTab(areaTabs("medium", { ...ALL, side: false }), "side", "reharm")).toBe("inspector");
    expect(selectedAreaTab(areaTabs("narrow", { ...ALL, palette: false }), "palette", "suggest")).toBe("inspector");
    expect(selectedAreaTab(areaTabs("medium", ALL), "palette", "suggest")).toBe("inspector");
    expect(selectedAreaTab([], "inspector", "suggest")).toBeNull();
  });
});

describe("Reiter-Regel bei neuer Auswahl", () => {
  it("ein neu gewählter Bereich wechselt auf „Reharmonisieren“", () => {
    expect(sideTabAfterSelection(false, true, "suggest")).toBe("reharm");
    expect(sideTabAfterSelection(false, true, "modulate")).toBe("reharm");
  });
  it("nicht vom Reiter „Melodie“, und nur beim Entstehen des Bereichs", () => {
    expect(sideTabAfterSelection(false, true, "melody")).toBe("melody");
    expect(sideTabAfterSelection(true, true, "suggest")).toBe("suggest");
    expect(sideTabAfterSelection(true, false, "reharm")).toBe("reharm");
  });
});

describe("Reiter per Tastatur", () => {
  const tabs: AreaTab[] = ["palette", "inspector", "suggest"];
  it("Pfeile im Kreis, Home/End an die Enden", () => {
    expect(tabKeyTarget(tabs, "palette", "ArrowRight")).toBe("inspector");
    expect(tabKeyTarget(tabs, "suggest", "ArrowRight")).toBe("palette");
    expect(tabKeyTarget(tabs, "palette", "ArrowLeft")).toBe("suggest");
    expect(tabKeyTarget(tabs, "inspector", "Home")).toBe("palette");
    expect(tabKeyTarget(tabs, "inspector", "End")).toBe("suggest");
  });
  it("andere Tasten und leere Leisten → null", () => {
    expect(tabKeyTarget(tabs, "palette", "Enter")).toBeNull();
    expect(tabKeyTarget([], "palette", "ArrowRight")).toBeNull();
  });
});

describe("Spaltenbreiten", () => {
  it("Vorgaben liegen in ihren Grenzen", () => {
    expect(COLUMN_DEFAULTS.palette).toBeGreaterThanOrEqual(PALETTE_MIN);
    expect(COLUMN_DEFAULTS.palette).toBeLessThanOrEqual(PALETTE_MAX);
    expect(COLUMN_DEFAULTS.side).toBeGreaterThanOrEqual(SIDE_MIN);
    expect(COLUMN_DEFAULTS.side).toBeLessThanOrEqual(SIDE_MAX);
  });
  it("mit Vorgaben bleibt die Mitte bei 1400 und 1440 über ihrem Minimum", () => {
    for (const w of [1400, 1440]) {
      const r = fitColumns(w, COLUMN_DEFAULTS.palette, COLUMN_DEFAULTS.side);
      expect(r).toEqual({ palette: COLUMN_DEFAULTS.palette, side: COLUMN_DEFAULTS.side });
      expect(w - r.palette! - r.side! - 2 * SPLITTER_SIZE).toBeGreaterThanOrEqual(MIDDLE_MIN);
    }
    const m = fitColumns(TIER_MEDIUM, COLUMN_DEFAULTS.palette, null);
    expect(TIER_MEDIUM - m.palette! - SPLITTER_SIZE).toBeGreaterThanOrEqual(MIDDLE_MIN);
  });
  it("Grenzen der Bereiche", () => {
    expect(fitColumns(3000, 10, 9999)).toEqual({ palette: PALETTE_MIN, side: SIDE_MAX });
    expect(fitColumns(3000, 9999, 1)).toEqual({ palette: PALETTE_MAX, side: SIDE_MIN });
    expect(fitColumns(3000, Number.NaN, null)).toEqual({ palette: COLUMN_DEFAULTS.palette, side: null });
  });
  it("die Mitte wird nie schmaler als ihr Minimum: erst die Seitenleiste, dann die Palette geben nach", () => {
    const w = 1450;
    const r = fitColumns(w, PALETTE_MAX, SIDE_MAX);
    expect(w - r.palette! - r.side! - 2 * SPLITTER_SIZE).toBe(MIDDLE_MIN);
    expect(r.palette).toBe(PALETTE_MAX - Math.max(0, PALETTE_MAX + SIDE_MIN + MIDDLE_MIN + 2 * SPLITTER_SIZE - w));
    const tight = fitColumns(PALETTE_MIN + SIDE_MIN + MIDDLE_MIN + 2 * SPLITTER_SIZE, PALETTE_MAX, SIDE_MAX);
    expect(tight).toEqual({ palette: PALETTE_MIN, side: SIDE_MIN });
  });
  it("reicht der Platz nicht einmal für die Minima, bleiben die Minima (die Seite scrollt)", () => {
    expect(fitColumns(800, 400, 400)).toEqual({ palette: PALETTE_MIN, side: SIDE_MIN });
  });
  it("Grenzen eines Trenners hängen vom anderen Bereich ab", () => {
    const l = columnLimits(1440, "palette", 340);
    expect(l.min).toBe(PALETTE_MIN);
    expect(l.max).toBe(Math.min(PALETTE_MAX, 1440 - 340 - MIDDLE_MIN - 2 * SPLITTER_SIZE));
    const s = columnLimits(1440, "side", 380);
    expect(s.max).toBe(Math.min(SIDE_MAX, 1440 - 380 - MIDDLE_MIN - 2 * SPLITTER_SIZE));
    // ohne den anderen Bereich nur ein Trenner
    expect(columnLimits(1100, "palette", null).max).toBe(Math.min(PALETTE_MAX, 1100 - MIDDLE_MIN - SPLITTER_SIZE));
    // zu eng: max nie unter min
    const tight = columnLimits(900, "palette", 400);
    expect(tight.max).toBe(tight.min);
  });
});

describe("Timeline-Höhe", () => {
  it("Grenzen: Mindesthöhe der Timeline, darunter bleibt der Inspektor sichtbar", () => {
    expect(timelineLimits(800)).toEqual({ min: TIMELINE_MIN, max: 800 - LOWER_MIN - SPLITTER_SIZE });
    expect(timelineLimits(300)).toEqual({ min: TIMELINE_FLOOR, max: TIMELINE_FLOOR });
  });
  it("wenig Höhe: die Timeline gibt bis zur Untergrenze nach, der Bereich darunter behält sein Minimum", () => {
    for (const space of [350, 400, 440]) {
      const { min, max } = timelineLimits(space);
      expect(min, `${space}`).toBe(max);
      expect(min, `${space}`).toBeGreaterThanOrEqual(TIMELINE_FLOOR);
      expect(min, `${space}`).toBeLessThan(TIMELINE_MIN);
      expect(timelineHeightFor(space, null) + SPLITTER_SIZE + LOWER_MIN, `${space}`).toBeLessThanOrEqual(space);
      expect(timelineHeightFor(space, 600) + SPLITTER_SIZE + LOWER_MIN, `${space}`).toBeLessThanOrEqual(space);
    }
    expect(timelineLimits(350).min).toBe(350 - LOWER_MIN - SPLITTER_SIZE);
    expect(timelineLimits(900)).toEqual({ min: TIMELINE_MIN, max: 900 - LOWER_MIN - SPLITTER_SIZE });
    expect(timelineLimits(TIMELINE_MIN + LOWER_MIN + SPLITTER_SIZE)).toEqual({ min: TIMELINE_MIN, max: TIMELINE_MIN });
    // harte Untergrenze: darunter scrollt die Timeline intern, der Rest wird abgeschnitten
    expect(timelineLimits(100)).toEqual({ min: TIMELINE_FLOOR, max: TIMELINE_FLOOR });
    expect(timelineLimits(0)).toEqual({ min: TIMELINE_FLOOR, max: TIMELINE_FLOOR });
  });
  it("ohne gemerkte Höhe ein Anteil des Platzes, sonst die gemerkte begrenzt", () => {
    const auto = timelineHeightFor(700, null);
    expect(auto).toBeGreaterThanOrEqual(TIMELINE_MIN);
    expect(auto).toBeLessThanOrEqual(timelineLimits(700).max);
    expect(timelineHeightFor(500, null)).toBe(TIMELINE_MIN);
    expect(timelineHeightFor(400, 300)).toBe(400 - LOWER_MIN - SPLITTER_SIZE);
    expect(timelineHeightFor(800, 50)).toBe(TIMELINE_MIN);
    expect(timelineHeightFor(800, 5000)).toBe(timelineLimits(800).max);
    expect(timelineHeightFor(800, 320)).toBe(320);
  });
  it("wächst mit großem Fenster (2560 × 1600) über die Mindesthöhe hinaus", () => {
    expect(timelineHeightFor(1300, null)).toBeGreaterThan(TIMELINE_MIN + 100);
  });
  it("Zeilenhöhen: Grundmaß bis TIMELINE_BASE, darüber wachsen Melodiespur und Akkorde begrenzt", () => {
    const base = timelineRows(TIMELINE_BASE);
    // darunter wird nur die Melodiespur niedriger (bis 36 px), die Akkordblöcke bleiben ganz sichtbar
    expect(timelineRows(100)).toEqual({ lane: 36, block: base.block });
    expect(timelineRows(TIMELINE_BASE - 40).lane).toBe(base.lane - 12);
    expect(timelineRows(TIMELINE_BASE - 40).block).toBe(base.block);
    const big = timelineRows(TIMELINE_BASE + 80);
    expect(big.lane).toBeGreaterThan(base.lane);
    expect(big.block).toBeGreaterThan(base.block);
    // Zuwachs nie größer als der Platz
    expect(big.lane - base.lane + big.block - base.block).toBeLessThanOrEqual(80);
    const huge = timelineRows(5000);
    expect(huge.lane).toBeLessThanOrEqual(120);
    expect(huge.block).toBeLessThanOrEqual(84);
    expect(Number.isInteger(timelineRows(TIMELINE_BASE + 33).lane)).toBe(true);
  });
});

describe("Trenner per Tastatur", () => {
  const lim = { min: 200, max: 500 };
  it("Pfeile in Richtung der Trennlinie, mit Umschalt größere Schritte", () => {
    expect(splitterKey("ArrowRight", false, 300, lim, "vertical")).toBe(316);
    expect(splitterKey("ArrowLeft", false, 300, lim, "vertical")).toBe(284);
    expect(splitterKey("ArrowRight", true, 300, lim, "vertical")).toBe(364);
    expect(splitterKey("ArrowDown", false, 300, lim, "horizontal")).toBe(316);
    expect(splitterKey("ArrowUp", false, 300, lim, "horizontal")).toBe(284);
  });
  it("umgekehrt für den rechten Bereich (Pfeil nach links verbreitert die Seitenleiste)", () => {
    expect(splitterKey("ArrowLeft", false, 300, lim, "vertical", true)).toBe(316);
    expect(splitterKey("ArrowRight", false, 300, lim, "vertical", true)).toBe(284);
  });
  it("Home/End an die Grenzen, begrenzt, andere Tasten → null", () => {
    expect(splitterKey("Home", false, 300, lim, "vertical")).toBe(200);
    expect(splitterKey("End", false, 300, lim, "vertical")).toBe(500);
    expect(splitterKey("ArrowRight", true, 490, lim, "vertical")).toBe(500);
    expect(splitterKey("ArrowUp", false, 300, lim, "vertical")).toBeNull();
    expect(splitterKey("ArrowLeft", false, 300, lim, "horizontal")).toBeNull();
    expect(splitterKey("Enter", false, 300, lim, "vertical")).toBeNull();
  });
});
