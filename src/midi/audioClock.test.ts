import { describe, expect, it } from "vitest";
import { AudioClockMap } from "./audioClock";

/**
 * Gespielte Uhren: Echtzeit `real` (ms). performance.now() mit 1 ms Auflösung; currentTime springt je Audio-Rückruf
 * um `frames` Samples (WebKit rendert mehrere 128er-Blöcke je Rückruf) und hinkt der Echtzeit entsprechend hinterher.
 * Wahrer Zusammenhang: perf = audio·1000 + offset (+ Drift).
 */
function sim(o: { offset?: number; frames?: number; rate?: number; driftPpm?: number } = {}) {
  const rate = o.rate ?? 48000;
  const frames = o.frames ?? 512;
  let offset = o.offset ?? 1234.567;
  const drift = (o.driftPpm ?? 0) * 1e-6;
  let real = 5000.25;
  let seed = 11;
  // mulberry32 (gleichmäßig, wiederholbar)
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  /** Wahre Audiozeit (s) zur Echtzeit. */
  const audioAt = (r: number) => ((r - offset) / 1000) * (1 - drift);
  const now = () => {
    const quantum = (frames / rate) * 1000;
    const audioMs = audioAt(real) * 1000;
    return { audio: (Math.floor(audioMs / quantum) * quantum) / 1000, perf: Math.floor(real) };
  };
  return {
    now,
    rand,
    advance: (ms: number) => (real += ms),
    /** Echtzeit, zu der die Audiozeit t (s) erklingt. */
    perfOf: (t: number) => (t * 1000) / (1 - drift) + offset,
    shiftAudio: (ms: number) => (offset += ms),
  };
}

describe("AudioClockMap", () => {
  it("gleiche Audiozeit → gleicher Zeitstempel, Schlagabstände exakt, Abweichung ≤ 2 ms", () => {
    for (const frames of [128, 512, 1024]) {
      const c = sim({ frames });
      const map = new AudioClockMap();
      const beats: number[] = [];
      // 60 s lang alle ≈ 25 ms ein Planungsdurchlauf (Tone), der fällige Schläge (alle 0,625 s) als Akkord plant –
      // jeder Ton des Akkords in einem eigenen Aufruf zu leicht anderer Zeit.
      let nextBeat = c.now().audio + 0.1;
      for (let i = 0; i < 2400; i++) {
        c.advance(20 + 10 * c.rand());
        // Takt des Tone-Kontexts („tick“, ≈ 25–50 ms): Messung ohne Ton.
        map.observe(c.now());
        while (nextBeat < c.now().audio + 0.1) {
          const stamps = [0, 1, 2, 3].map(() => {
            c.advance(0.05 + 0.3 * c.rand());
            return map.toPerf(nextBeat, c.now());
          });
          // Alle Töne eines Akkords bekommen denselben Zeitstempel; nach dem Einschwingen (5 s) höchstens 2 ms neben
          // der wahren Zeit.
          expect(new Set(stamps).size).toBe(1);
          if (i > 200) expect(Math.abs(stamps[0] - c.perfOf(nextBeat))).toBeLessThanOrEqual(2);
          beats.push(stamps[0]);
          nextBeat += 0.625;
        }
      }
      const gaps = beats.slice(1).map((b, i) => b - beats[i]);
      // Nach dem Einschwingen (erste 5 s = 8 Schläge) sind die Abstände exakt; höchstens selten (hier: einmal in
      // 60 s) verankert eine bessere Messung um weniger als 2 ms neu.
      const late = gaps.slice(8).filter((g) => Math.abs(g - 625) > 1e-6);
      expect(late.length, `frames=${frames}`).toBeLessThanOrEqual(1);
      for (const g of late) expect(Math.abs(g - 625)).toBeLessThan(2);
    }
  });

  it("nach einem Aussetzer der Audiouhr (Suspend) folgt die Abbildung nach wenigen Aufrufen", () => {
    const c = sim();
    const map = new AudioClockMap();
    for (let i = 0; i < 200; i++) {
      c.advance(25 * c.rand() + 5);
      map.toPerf(1, c.now());
    }
    c.shiftAudio(500);
    let last = 0;
    // Nach drei Aufrufen ist der Sprung übernommen (≤ ein Audio-Rückruf daneben), nach ≈ 1 s wieder genau.
    for (let i = 0; i < 3; i++) {
      c.advance(25 * c.rand() + 5);
      const t = c.now().audio + 0.1;
      last = Math.abs(map.toPerf(t, c.now()) - c.perfOf(t));
    }
    expect(last).toBeLessThanOrEqual(12);
    for (let i = 0; i < 40; i++) {
      c.advance(25 * c.rand() + 5);
      const t = c.now().audio + 0.1;
      last = Math.abs(map.toPerf(t, c.now()) - c.perfOf(t));
    }
    expect(last).toBeLessThanOrEqual(2);
  });

  it("langsam laufende Audiouhr (50 ppm): Abweichung bleibt klein, selten neu verankert", () => {
    const c = sim({ driftPpm: 50 });
    const map = new AudioClockMap();
    let worst = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 6000; i++) {
      c.advance(10 + 20 * c.rand());
      const t = c.now().audio + 0.1;
      const p = map.toPerf(t, c.now());
      seen.add(Math.round((p - t * 1000) * 1e6));
      if (i > 40) worst = Math.max(worst, Math.abs(p - c.perfOf(t)));
    }
    expect(worst).toBeLessThanOrEqual(4);
    // ≈ 120 s × 50 ppm = 6 ms Drift → etwa ein Anker je ms Drift (plus Einschwingen)
    expect(seen.size).toBeLessThanOrEqual(10);
  });

  it("Kontext neu (currentTime beginnt bei 0): sofort neu verankert", () => {
    const c = sim();
    const map = new AudioClockMap();
    for (let i = 0; i < 100; i++) {
      c.advance(25);
      map.toPerf(1, c.now());
    }
    c.shiftAudio(60_000);
    let last = 0;
    for (let i = 0; i < 4; i++) {
      c.advance(25);
      const t = c.now().audio + 0.1;
      last = Math.abs(map.toPerf(t, c.now()) - c.perfOf(t));
    }
    expect(last).toBeLessThanOrEqual(1.5);
  });
});
