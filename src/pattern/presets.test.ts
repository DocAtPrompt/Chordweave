import { describe, expect, it } from "vitest";
import { stepCount, stepsPerBar } from "./model";
import { DEFAULT_PRESET_ID, PRESETS, PRESET_IDS, presetCopy, presetIdOf } from "./presets";

describe("Presets", () => {
  it("sind gültig", () => {
    for (const p of PRESETS) {
      expect(p.steps).toHaveLength(stepCount(p));
      if (p.voiceGrid) expect(p.voiceGrid.bass).toHaveLength(stepCount(p));
      expect(p.steps.every((s) => s.velocity > 0 && s.velocity <= 1)).toBe(true);
    }
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });
  it("liefert unabhängige Kopien mit neuer ID", () => {
    const a = presetCopy("bossa");
    const b = presetCopy("preset-bossa");
    expect(a.id).not.toBe(b.id);
    expect(a.name).toBe("bossa");
    expect(presetCopy("bossa", "Bossa Nova").name).toBe("Bossa Nova");
    a.steps[0].on = false;
    expect(PRESETS.find((p) => p.id === "preset-bossa")!.steps[0].on).toBe(true);
  });
  it("hat „Liegend“ ohne Schritte als Standard", () => {
    const p = presetCopy(DEFAULT_PRESET_ID);
    expect(p.steps.some((s) => s.on)).toBe(false);
    expect(p.anchor).toBe(true);
  });
  it("kennt die Vorlagen-ID nur für Patterns aus PRESETS", () => {
    expect(PRESETS.map(presetIdOf)).toEqual(PRESET_IDS);
    expect(presetIdOf(presetCopy("bossa"))).toBeNull();
  });
  it("Taktart-Vorlagen: Taktart, Betonung auf der Eins und den Gruppenanfängen", () => {
    const meters = Object.fromEntries(PRESETS.map((p) => [p.id.slice(7), `${p.meter.num}/${p.meter.den}`]));
    expect(meters).toMatchObject({
      hold: "4/4", waltz34: "3/4", arp34: "3/4", ballad68: "6/8", arp68: "6/8", shuffle128: "12/8", groups58: "5/8", groups78: "7/8",
    });
    for (const id of ["ballad68", "shuffle128", "groups58", "groups78", "arp68"]) {
      const p = PRESETS.find((x) => x.id === `preset-${id}`)!;
      const per = stepsPerBar(p.meter);
      const vel = (i: number) => (p.steps[i].on ? p.steps[i].velocity : 0);
      // Gruppenanfänge in Schritten (Achtel = 2 Schritte)
      const starts = [0];
      const groups = { 6: [3, 3], 12: [3, 3, 3, 3], 5: [3, 2], 7: [2, 2, 3] }[p.meter.num]!;
      for (const g of groups.slice(0, -1)) starts.push(starts.at(-1)! + g * 2);
      const weak = Array.from({ length: per }, (_, i) => i).filter((i) => !starts.includes(i) && p.steps[i].on);
      expect(weak.length).toBeGreaterThan(0);
      for (const s of starts) for (const w of weak) expect(vel(s)).toBeGreaterThan(vel(w));
      expect(vel(0)).toBe(Math.max(...p.steps.map((x) => (x.on ? x.velocity : 0))));
    }
  });
  it("wirft bei unbekanntem Preset", () => {
    expect(() => presetCopy("nope")).toThrow();
  });
});
