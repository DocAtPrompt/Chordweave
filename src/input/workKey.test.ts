import { describe, expect, it } from "vitest";
import type { Key } from "../theory";
import { liveChainStep, trackerKeyStep } from "./workKey";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };

describe("Tracker-Rücksetzen bei geänderter Arbeitstonart", () => {
  it("setzt nur bei geändertem Paar Grundton/Skala zurück", () => {
    expect(trackerKeyStep(null, C, false)).toEqual({ tracked: "C|major", reset: true });
    expect(trackerKeyStep("C|major", { ...C }, false)).toEqual({ tracked: "C|major", reset: false });
    expect(trackerKeyStep("C|major", G, false)).toEqual({ tracked: "G|major", reset: true });
  });
  it("nie während der Aufnahme (ein gehaltener Akkord würde geteilt)", () => {
    expect(trackerKeyStep("C|major", G, true)).toEqual({ tracked: "G|major", reset: false });
  });
});

describe("Kette der Live-Führung zurücksetzen", () => {
  it("bei jedem Laden und beim Umstellen der Darstellung, nicht beim ersten Lauf", () => {
    let s = liveChainStep(null, 1, true);
    expect(s.reset).toBe(false);
    s = liveChainStep(s.tracked, 1, true);
    expect(s.reset).toBe(false);
    s = liveChainStep(s.tracked, 1, false); // umgestellt
    expect(s.reset).toBe(true);
    s = liveChainStep(s.tracked, 2, false); // anderes Projekt geladen
    expect(s.reset).toBe(true);
  });
});
