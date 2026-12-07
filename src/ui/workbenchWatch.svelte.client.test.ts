// Effekte der Werkbank (Projekt „client“, Muster `restartWatch.svelte.client.test.ts`): Reiter-Regel bei neuer Auswahl,
// Merken des Seitenleisten-Reiters, „Seitenleiste zeigen“ je Breitenstufe.
import { beforeEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { DEFAULT_VIEW } from "./uiSettings";
import { setViewVisible, uiSettings } from "./uiSettings.svelte";
import { revealSideTab, ui } from "./uiState.svelte";
import { watchWorkbench } from "./workbenchWatch.svelte";
import type { SideTab, WidthTier } from "./layout";

function setup(tier: WidthTier = "medium", tab: SideTab = "suggest") {
  uiSettings.view = structuredClone(DEFAULT_VIEW);
  ui.sideTab = tab;
  const state = $state({ count: 0, tier });
  const stop = $effect.root(() => {
    watchWorkbench(() => state.count, () => state.tier);
  });
  flushSync();
  const select = (count: number) => {
    state.count = count;
    flushSync();
  };
  return { state, select, stop };
}

beforeEach(() => {
  ui.sideTab = "suggest";
});

describe("Reiter-Regel bei neuer Auswahl", () => {
  it("ein neu entstandener Bereich wechselt auf „Reharmonisieren“, ein weiterer Akkord im Bereich nicht noch einmal", () => {
    const { select, stop } = setup("wide", "suggest");
    select(1);
    expect(ui.sideTab).toBe("suggest");
    select(2);
    expect(ui.sideTab).toBe("reharm");
    ui.sideTab = "modulate";
    flushSync();
    select(3);
    expect(ui.sideTab).toBe("modulate");
    select(0);
    select(2);
    expect(ui.sideTab).toBe("reharm");
    stop();
  });
  it("nicht vom Reiter „Melodie“ (dort ist der Bereich der des Harmonisierens)", () => {
    const { select, stop } = setup("medium", "melody");
    select(4);
    expect(ui.sideTab).toBe("melody");
    stop();
  });
  it("ändert den Reiterbereich nicht (Inspektor bzw. Palette bleiben)", () => {
    const { select, stop } = setup("narrow", "suggest");
    select(2);
    expect(ui.sideTab).toBe("reharm");
    expect(uiSettings.view.tabs).toEqual(DEFAULT_VIEW.tabs);
    stop();
  });
});

describe("Seitenleisten-Reiter merken", () => {
  it("jeder Wechsel landet in den Geräte-Einstellungen", () => {
    const { select, stop } = setup("wide", "suggest");
    expect(uiSettings.view.sideTab).toBe("suggest");
    ui.sideTab = "melody";
    flushSync();
    expect(uiSettings.view.sideTab).toBe("melody");
    ui.sideTab = "suggest";
    flushSync();
    select(2);
    expect(uiSettings.view.sideTab).toBe("reharm");
    stop();
  });
});

describe("Seitenleiste gezielt zeigen", () => {
  for (const tier of ["medium", "narrow"] as const) {
    it(`„${tier}“: der Reiterbereich wechselt auf die Seitenleiste`, () => {
      const { stop } = setup(tier, "suggest");
      expect(uiSettings.view.tabs[tier]).not.toBe("side");
      revealSideTab("modulate");
      flushSync();
      expect(uiSettings.view.tabs[tier]).toBe("side");
      expect(ui.sideTab).toBe("modulate");
      stop();
    });
  }
  it("„breit“: kein Reiterbereich, gemerkte Reiter bleiben", () => {
    const { stop } = setup("wide", "suggest");
    revealSideTab("modulate");
    flushSync();
    expect(uiSettings.view.tabs).toEqual(DEFAULT_VIEW.tabs);
    expect(ui.sideTab).toBe("modulate");
    stop();
  });
  it("blendet eine ausgeblendete Seitenleiste ein und wechselt dann", () => {
    const { stop } = setup("medium", "suggest");
    setViewVisible("side", false);
    flushSync();
    revealSideTab("modulate");
    flushSync();
    expect(uiSettings.view.side).toBe(true);
    expect(uiSettings.view.tabs.medium).toBe("side");
    stop();
  });
  it("ein Wechsel nur des Reiters (ohne `revealSideTab`) wechselt den Reiterbereich nicht", () => {
    const { stop } = setup("medium", "suggest");
    ui.sideTab = "modulate";
    flushSync();
    expect(uiSettings.view.tabs.medium).toBe("inspector");
    stop();
  });
});
