// Setter der Ansicht: Reiter je Stufe, Umschalten mit Schutz gegen doppelten Fang, „Seitenleiste zeigen“ blendet sie
// ein. Gespeichert wird nur bei einer Änderung.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VIEW } from "./uiSettings";
import { setAreaGroup, setTimelineZoom, setTimelineZoomFit, setViewVisible, toggleViewArea, uiSettings } from "./uiSettings.svelte";
import { revealSideTab, ui } from "./uiState.svelte";
import { VIEW_TOGGLE_GUARD_MS } from "./viewGuard";

let setItem: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem, getItem: () => null, removeItem: () => {} });
  uiSettings.view = structuredClone(DEFAULT_VIEW);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Reiter je Stufe merken", () => {
  it("„mittel“ merkt keine Palette (sie steht dort als Spalte) – ignoriert, nicht gespeichert", () => {
    setAreaGroup("medium", "palette");
    expect(uiSettings.view.tabs).toEqual(DEFAULT_VIEW.tabs);
    expect(setItem).not.toHaveBeenCalled();
  });
  it("ohne Änderung kein Speichern", () => {
    setAreaGroup("medium", "inspector");
    setAreaGroup("narrow", "palette");
    expect(setItem).not.toHaveBeenCalled();
  });
  it("Änderung je Stufe: nur diese Stufe, gespeichert", () => {
    setAreaGroup("medium", "side");
    expect(uiSettings.view.tabs).toEqual({ medium: "side", narrow: "palette" });
    setAreaGroup("narrow", "inspector");
    expect(uiSettings.view.tabs).toEqual({ medium: "side", narrow: "inspector" });
    expect(setItem).toHaveBeenCalledTimes(2);
  });
});

describe("Bereich umschalten", () => {
  it("schaltet um und speichert; ein zweiter Aufruf desselben Bereichs innerhalb von 150 ms gilt nicht", () => {
    const t0 = 1_000_000;
    expect(toggleViewArea("palette", t0)).toBe(true);
    expect(uiSettings.view.palette).toBe(false);
    expect(toggleViewArea("palette", t0 + VIEW_TOGGLE_GUARD_MS - 1)).toBe(false);
    expect(uiSettings.view.palette).toBe(false);
    expect(toggleViewArea("side", t0 + 10)).toBe(true);
    expect(uiSettings.view.side).toBe(false);
    expect(toggleViewArea("palette", t0 + VIEW_TOGGLE_GUARD_MS)).toBe(true);
    expect(uiSettings.view.palette).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(3);
  });
  it("Schalter der Ansicht ohne Änderung speichert nicht", () => {
    setViewVisible("pattern", true);
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("Seitenleiste gezielt zeigen", () => {
  it("blendet eine ausgeblendete Seitenleiste ein, wählt den Reiter und zählt hoch", () => {
    setViewVisible("side", false);
    const before = ui.sideReveal;
    revealSideTab("modulate");
    expect(uiSettings.view.side).toBe(true);
    expect(ui.sideTab).toBe("modulate");
    expect(ui.sideReveal).toBe(before + 1);
  });
  it("sichtbare Seitenleiste bleibt, kein Speichern der Ansicht", () => {
    revealSideTab("melody");
    expect(uiSettings.view.side).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("Zoom der Timeline", () => {
  it("eine feste Stufe beendet „Einpassen“; gemerkt im Feld view", () => {
    setTimelineZoomFit(true);
    expect(uiSettings.view.zoomFit).toBe(true);
    setTimelineZoom(48);
    expect(uiSettings.view).toMatchObject({ zoom: 48, zoomFit: false });
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(JSON.parse(setItem.mock.calls[1][1] as string).view).toMatchObject({ zoom: 48, zoomFit: false });
  });
  it("ohne Änderung kein Speichern; Einpassen aus lässt die Stufe", () => {
    setTimelineZoom(36);
    setTimelineZoomFit(false);
    expect(setItem).not.toHaveBeenCalled();
    setTimelineZoom(64);
    setTimelineZoomFit(true);
    setTimelineZoomFit(false);
    expect(uiSettings.view).toMatchObject({ zoom: 64, zoomFit: false });
  });
});
