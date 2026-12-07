import * as Tone from "tone";
import { describe, expect, it } from "vitest";
import wavSource from "../export/wav.ts?raw";
import { waveCacheOwner, withOwnWaveCache } from "./waveCache";

describe("eigener Wellenform-Zwischenspeicher beim Offline-Rendern (WAV-Export)", () => {
  it("Tone.js führt den Zwischenspeicher als statisches Feld (sonst greift der Schutz nicht – Tone-Update prüfen)", () => {
    const owner = waveCacheOwner();
    expect(owner).not.toBeNull();
    expect(owner).toBe(Tone.Oscillator as unknown);
  });

  it("während des Renderns leer, danach wieder der alte Stand – auch bei einem Fehler", async () => {
    const live = [{ wave: "live" }];
    const owner = { _periodicWaveCache: live as unknown[] };
    const seen = await withOwnWaveCache(owner, async () => {
      const inside = owner._periodicWaveCache;
      inside.push({ wave: "offline" });
      return inside.length;
    });
    expect(seen).toBe(1);
    expect(owner._periodicWaveCache).toBe(live);
    expect(live).toEqual([{ wave: "live" }]);
    await expect(withOwnWaveCache(owner, async () => {
      throw new Error("Renderfehler");
    })).rejects.toThrow("Renderfehler");
    expect(owner._periodicWaveCache).toBe(live);
  });

  it("ohne Zwischenspeicher (anderes Tone) läuft das Rendern unverändert", async () => {
    expect(await withOwnWaveCache(null, async () => 7)).toBe(7);
  });

  it("renderWav rendert mit eigenem Zwischenspeicher (Quelltext)", () => {
    expect(wavSource).toMatch(/withOwnWaveCache\(waveCacheOwner\(\), \(\) =>\s*Tone\.Offline\(/);
  });
});
