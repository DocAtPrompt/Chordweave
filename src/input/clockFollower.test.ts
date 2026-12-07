import { describe, expect, it } from "vitest";
import { parseMessage } from "../midi/messages";
import { finishRecording, recGrid } from "./recorder";
import { makeChord } from "../theory";
import { CLOCK_LOST_MS, ClockFollower, SyncRegulator, mapToTimeline, regulate, type ClockCommand, type ClockMessage } from "./clockFollower";

/** Reproduzierbarer Zufall (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simulierte DAW-Uhr: Ticks im Tempo mit optionalem Zittern der Zeitstempel (± jitterMs). */
class Daw {
  t = 1000;
  private next = 1000;
  readonly out: ClockCommand[] = [];
  constructor(readonly f: ClockFollower, private readonly jitterMs = 0, private readonly random = rng(1)) {}
  ticks(n: number, bpm: number): ClockCommand[] {
    const got: ClockCommand[] = [];
    const step = 60000 / bpm / 24;
    for (let i = 0; i < n; i++) {
      this.t = this.next + (this.random() * 2 - 1) * this.jitterMs;
      this.next += step + this.pending;
      this.pending = 0;
      got.push(...this.f.tick(this.t));
    }
    this.out.push(...got);
    return got;
  }
  /** Verschiebt den nächsten Tick (Ausreißer) bzw. alle folgenden (Pause). */
  late(ms: number, all = false): void {
    this.next += ms;
    if (!all) this.pending = -ms;
  }
  private pending = 0;
  /** n Ticks im Tempo, die gebündelt ankommen: alle mit dem Zeitstempel des letzten (± spreadMs). */
  bundle(n: number, bpm: number, spreadMs = 0.3): ClockCommand[] {
    const step = 60000 / bpm / 24;
    const last = this.next + (n - 1) * step;
    const got: ClockCommand[] = [];
    for (let i = 0; i < n; i++) {
      this.t = last + (i * spreadMs) / n;
      got.push(...this.f.tick(this.t));
    }
    this.next = last + step;
    this.out.push(...got);
    return got;
  }
  beats(n: number, bpm: number): ClockCommand[] {
    return this.ticks(n * 24, bpm);
  }
}

const tempos = (cmds: ClockCommand[]) => cmds.filter((c) => c.type === "tempo").map((c) => (c.type === "tempo" ? c.bpm : 0));
const types = (cmds: ClockCommand[]) => cmds.map((c) => c.type);

describe("ClockFollower – Tempo", () => {
  it("schätzt das Tempo aus gleichmäßigen Ticks", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    expect(f.bpm).toBeNull();
    daw.ticks(5, 120);
    expect(f.bpm).toBeNull(); // zu wenige Abstände
    daw.beats(2, 120);
    expect(f.bpm).toBeCloseTo(120, 1);
    expect(tempos(daw.out)).toHaveLength(1);
  });
  it("lässt das Tempo bei ±2 ms Zittern nach dem Einschwingen nicht springen", () => {
    for (const [bpm, seed] of [[120, 1], [90, 7], [174, 3], [60, 11], [240, 5], [200, 9]] as const) {
      const f = new ClockFollower();
      const daw = new Daw(f, 2, rng(seed));
      daw.beats(9, bpm); // volles Schätzfenster: 192 Abstände
      expect(Math.abs(f.bpm! - bpm), `${bpm}`).toBeLessThanOrEqual(0.5);
      const later = daw.beats(64, bpm);
      expect(tempos(later), `${bpm} BPM, Seed ${seed}`).toEqual([]);
      expect(Math.abs(f.bpm! - bpm)).toBeLessThanOrEqual(0.5);
    }
  });
  it("bleibt über viele Zufallsfolgen stabil (Zittern ±2 ms, 40–240 BPM)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const bpm = 40 + ((seed * 37) % 201);
      const f = new ClockFollower();
      const daw = new Daw(f, 2, rng(seed));
      daw.beats(9, bpm);
      expect(tempos(daw.beats(32, bpm)), `${bpm} BPM, Seed ${seed}`).toEqual([]);
      expect(Math.abs(f.bpm! - bpm)).toBeLessThanOrEqual(0.5);
    }
  }, 30_000);
  it("folgt einem Tempowechsel innerhalb von zwei Schlägen", () => {
    const f = new ClockFollower();
    const daw = new Daw(f, 1);
    daw.beats(4, 120);
    daw.beats(2, 100);
    expect(f.bpm).toBeCloseTo(100, 0);
    expect(Math.abs(f.bpm! - 100)).toBeLessThanOrEqual(0.5);
  });
  it("ignoriert kleine Änderungen unter 0,5 BPM", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(9, 120);
    expect(tempos(daw.beats(8, 120.3))).toEqual([]);
    expect(tempos(daw.beats(4, 121)).length).toBeGreaterThan(0);
    expect(Math.abs(f.bpm! - 121)).toBeLessThanOrEqual(0.5);
  });
  it("übersteht einen einzelnen verspäteten Tick", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(4, 120);
    const before = f.bpm;
    daw.late(8); // ein Tick 8 ms zu spät
    expect(tempos(daw.beats(4, 120))).toEqual([]);
    expect(f.bpm).toBe(before);
  });
});

describe("ClockFollower – gebündelte und verspätete Ticks", () => {
  it("bleibt bei gebündelten Ticks (12 fast gleiche Zeitstempel) ruhig", () => {
    for (const bpm of [80, 120, 174]) {
      const f = new ClockFollower();
      const daw = new Daw(f, 1, rng(bpm));
      daw.beats(9, bpm);
      const later: ClockCommand[] = [];
      for (let i = 0; i < 6; i++) {
        later.push(...daw.bundle(12, bpm));
        later.push(...daw.beats(3, bpm));
      }
      const all = tempos(later);
      expect(all.every((t) => Math.abs(t - bpm) <= 2), `${bpm}: ${all.join(", ")}`).toBe(true);
      expect(Math.abs(f.bpm! - bpm)).toBeLessThanOrEqual(1);
    }
  });
  it("übersteht einen Bündel gleich nach dem Start der Schätzung", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.ticks(30, 120);
    daw.bundle(12, 120);
    daw.beats(6, 120);
    const all = tempos(daw.out);
    expect(Math.max(...all), all.join(", ")).toBeLessThanOrEqual(400);
    expect(Math.abs(f.bpm! - 120)).toBeLessThanOrEqual(1);
  });
  it("folgt auch dauerhaft gebündelter Clock (je 12 Ticks)", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    for (let i = 0; i < 40; i++) daw.bundle(12, 100);
    expect(Math.abs(f.bpm! - 100)).toBeLessThanOrEqual(1);
    const late = tempos(daw.out.slice(-200));
    expect(late.every((t) => t >= 20 && t <= 400)).toBe(true);
  });
  it("übersteht einzelne, zufällig verspätete Ticks (bis 15 ms)", () => {
    const random = rng(42);
    const f = new ClockFollower();
    const daw = new Daw(f, 1, rng(3));
    daw.beats(9, 120);
    const later: ClockCommand[] = [];
    for (let i = 0; i < 40; i++) {
      daw.late(random() * 15);
      later.push(...daw.ticks(24, 120));
    }
    expect(tempos(later)).toEqual([]);
  });
  it("meldet nie Tempi außerhalb von 20–400 BPM", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(3, 600);
    expect(f.bpm).toBe(400);
    const g = new ClockFollower();
    new Daw(g).ticks(12, 15);
    expect(g.bpm).toBe(20);
  });
});

describe("ClockFollower – Transport", () => {
  it("startet beim ersten Tick nach Start ab Takt 1 und zählt die Position", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(2, 120); // Clock läuft schon (Tempo bekannt)
    expect(f.start(daw.t)).toEqual([]);
    expect(f.waiting).toBe(true);
    const first = daw.ticks(1, 120);
    expect(first).toEqual([{ type: "start", position: 0, bpm: 120 }]);
    expect(f.running).toBe(true);
    daw.ticks(11, 120);
    expect(f.position).toBeCloseTo(11 / 24, 9);
    const sync = daw.ticks(13, 120);
    expect(sync).toEqual([{ type: "sync", position: 1 }]);
  });
  it("startet ab der zuvor gesendeten Song Position", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(1, 120); // Tempo bekannt
    f.songPosition(16, daw.t); // Takt 2
    f.start(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 4 }]);
    // Ohne neue Song Position beginnt der nächste Start wieder von vorn
    f.stop();
    f.start(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 0 }]);
  });
  it("stoppt, merkt die Position und setzt mit Continue dort fort", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    f.start(daw.t);
    daw.beats(2, 120); // 48 Ticks: Positionen 0 … 47/24
    expect(f.stop()).toEqual([{ type: "stop", position: 2 }]);
    expect(f.running).toBe(false);
    daw.ticks(30, 120); // Clock läuft im Stillstand weiter: zählt nicht
    f.continue(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 2 }]);
  });
  it("setzt mit Continue an einer neuen Song Position fort", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    f.start(daw.t);
    daw.beats(1, 120);
    f.stop();
    f.songPosition(6);
    f.continue(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 1.5 }]);
  });
  it("zählt die Beats seit dem Start monoton, auch über Song Position (Cycle) hinweg", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(1, 120);
    f.start(daw.t);
    daw.beats(2, 120);
    expect(f.elapsed).toBeCloseTo(47 / 24, 9);
    f.songPosition(0, daw.t); // Cycle zurück an den Anfang
    daw.ticks(1, 120);
    expect(f.position).toBe(0);
    expect(f.elapsed).toBe(2);
    f.stop();
    f.start(daw.t);
    daw.ticks(1, 120);
    expect(f.elapsed).toBe(0);
  });
  it("friert die Laufzeit bei Stop und Ausfall ein (Aufnahme kürzt den letzten Akkord nicht)", () => {
    const C = makeChord("C", "maj");
    const F = makeChord("F", "maj");
    for (const how of ["stop", "lost"] as const) {
      const f = new ClockFollower();
      const daw = new Daw(f);
      f.start(daw.t);
      daw.beats(8, 120);
      if (how === "stop") f.stop();
      else expect(types(f.lost(daw.t + CLOCK_LOST_MS + 1))).toEqual(["lost"]);
      expect(f.running, how).toBe(false);
      expect(f.elapsed, how).toBe(8);
      const rec = finishRecording([{ beat: 0, chord: C }, { beat: 4, chord: F }], f.elapsed, recGrid("beat", { num: 4, den: 4 }), { maxBeats: 512, initial: null });
      expect(rec.beats, how).toEqual([4, 4]);
      // bis zum nächsten Start/Continue
      f.continue(daw.t);
      expect(f.elapsed, how).toBe(0);
    }
  });
  it("springt bei Song Position während der Wiedergabe", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    f.start(daw.t);
    daw.beats(1, 120);
    expect(f.songPosition(32)).toEqual([{ type: "seek", position: 8 }]);
    daw.ticks(1, 120);
    expect(f.position).toBe(8);
  });
  it("verschiebt den Start ohne bekanntes Tempo bis zur ersten Schätzung (Position des ersten Ticks)", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    f.start(daw.t);
    expect(daw.ticks(6, 120)).toEqual([]);
    expect(f.running).toBe(true);
    const next = daw.ticks(1, 120);
    expect(types(next)).toEqual(["tempo", "start"]);
    expect(next[1]).toEqual({ type: "start", position: 0, bpm: 120 });
    // Weiter wie gewohnt: Sync nach einem Beat ab dem ersten Tick
    expect(types(daw.ticks(17, 120))).toEqual([]);
    expect(types(daw.ticks(1, 120))).toEqual(["sync"]);
  });
  it("Song Position im Wartezustand gilt nur für diesen Start", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(1, 120);
    f.start(daw.t);
    f.songPosition(8, daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 2 }]);
    f.stop();
    f.start(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 0 }]);
  });
  it("Start beachtet nur eine Song Position unmittelbar davor (≤ 100 ms), Continue jede", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(1, 120);
    f.songPosition(16, daw.t - 150);
    f.start(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 0 }]);
    f.stop();
    f.songPosition(16, daw.t - 80);
    f.start(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 4 }]);
    f.stop();
    f.songPosition(8, daw.t - 5000);
    f.continue(daw.t);
    expect(daw.ticks(1, 120)).toMatchObject([{ type: "start", position: 2 }]);
  });
  it("Stop im Stillstand meldet nichts", () => {
    expect(new ClockFollower().stop()).toEqual([]);
  });
  it("interpoliert die Position zwischen Ticks, höchstens bis zum nächsten Tick", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(2, 120);
    f.start(daw.t);
    daw.ticks(25, 120); // Position 1
    expect(f.positionAt(daw.t + 500 / 48)).toBeCloseTo(1 + 1 / 48, 6);
    expect(f.positionAt(daw.t + 400)).toBeCloseTo(1 + 1 / 24, 6);
  });
  it("verarbeitet Nachrichten aus midi/messages", () => {
    const f = new ClockFollower();
    const m = (b: number[]): ClockMessage => parseMessage(b) as ClockMessage;
    for (let i = 0; i < 10; i++) f.receive(m([0xf8]), -250 + i * 20);
    f.receive(m([0xf2, 8, 0]), 0);
    f.receive(m([0xfa]), 0);
    expect(f.receive(m([0xf8]), 5)).toMatchObject([{ type: "start", position: 2 }]);
    expect(types(f.receive(m([0xfc]), 10))).toEqual(["stop"]);
    expect(f.receive({ type: "noteOn", channel: 1, note: 60, velocity: 1 } as unknown as ClockMessage, 10)).toEqual([]);
  });
});

describe("ClockFollower – Ausfall", () => {
  it("meldet nach 500 ms ohne Tick während der Wiedergabe einmal „verloren“", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    f.start(daw.t);
    daw.beats(2, 120);
    expect(f.lost(daw.t + CLOCK_LOST_MS - 1)).toEqual([]);
    expect(f.lost(daw.t + CLOCK_LOST_MS + 1)).toEqual([{ type: "lost" }]);
    expect(f.running).toBe(false);
    expect(f.bpm).toBeNull();
    expect(f.lost(daw.t + 2000)).toEqual([]);
  });
  it("meldet keinen Ausfall im Stillstand", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(1, 120);
    expect(f.lost(daw.t + 5000)).toEqual([]);
  });
  it("meldet einen Ausfall, wenn nach Start kein Tick kommt", () => {
    const f = new ClockFollower();
    f.start(100);
    expect(f.lost(100 + CLOCK_LOST_MS + 1)).toEqual([{ type: "lost" }]);
    expect(f.waiting).toBe(false);
  });
  it("beginnt die Tempo-Schätzung nach einer Pause neu", () => {
    const f = new ClockFollower();
    const daw = new Daw(f);
    daw.beats(2, 120);
    daw.late(2000, true);
    daw.beats(2, 90);
    expect(f.bpm).toBeCloseTo(90, 1);
  });
});

describe("Abbildung auf die Timeline", () => {
  it("läuft ohne Loop einmal durch, danach Stille", () => {
    expect(mapToTimeline(5, { length: 16, loop: null })).toEqual({ position: 5, ended: false });
    expect(mapToTimeline(16, { length: 16, loop: null })).toEqual({ position: 16, ended: true });
  });
  it("läuft bis zum Loop-Start linear, danach wiederholt sich der Loop-Bereich fortlaufend", () => {
    const loop = { start: 4, end: 8 };
    expect([0, 3.5, 4, 7.5, 8, 9, 100].map((p) => mapToTimeline(p, { length: 16, loop }).position)).toEqual([0, 3.5, 4, 7.5, 4, 5, 4]);
    expect(mapToTimeline(100, { length: 16, loop }).ended).toBe(false);
    // Loop 4–12: DAW 4 → 4, DAW 12 → 4, DAW 13 → 5
    const loop2 = { start: 4, end: 12 };
    expect([4, 12, 13, 20].map((p) => mapToTimeline(p, { length: 16, loop: loop2 }).position)).toEqual([4, 4, 5, 4]);
  });
  it("behandelt einen leeren Loop-Bereich wie keinen Loop", () => {
    expect(mapToTimeline(3, { length: 16, loop: { start: 4, end: 4 } })).toEqual({ position: 3, ended: false });
  });
});

describe("Nachregelung", () => {
  it("lässt das Tempo ohne Abweichung unverändert", () => {
    expect(regulate(4, 4, 120)).toEqual({ type: "tempo", bpm: 120 });
    expect(regulate(4, 4.002, 120)).toEqual({ type: "tempo", bpm: 120 });
  });
  it("gleicht kleine Abweichungen über das Tempo aus (höchstens ±2 %)", () => {
    expect(regulate(4, 4.01, 120)).toEqual({ type: "tempo", bpm: 121.2 });
    expect(regulate(4, 4.1, 120)).toEqual({ type: "tempo", bpm: 122.4 });
    expect(regulate(4.1, 4, 120)).toEqual({ type: "tempo", bpm: 117.6 });
    expect(regulate(4, 4.25, 120)).toEqual({ type: "tempo", bpm: 122.4 });
  });
  it("springt ab mehr als einem 16tel hart", () => {
    expect(regulate(4, 4.26, 120)).toEqual({ type: "seek", position: 4.26 });
    expect(regulate(4.5, 4, 120)).toEqual({ type: "seek", position: 4 });
  });
  it("rechnet im Loop über die Grenze", () => {
    expect(regulate(7.99, 4.01, 120, 4)).toEqual({ type: "tempo", bpm: 122.4 });
    expect(regulate(4.01, 7.99, 120, 4)).toEqual({ type: "tempo", bpm: 117.6 });
  });
});

/**
 * Geschlossene Schleife wie im clockService: DAW mit Tempoverlauf (BPM als Funktion der DAW-Position) → Ticks →
 * ClockFollower → Player-Modell (Tempo mit linearer Rampe, harter Sprung). Gemessen wird die Abweichung
 * Player − DAW bei jedem Sync und die Zahl harter Sprünge.
 */
function closedLoop(tempoAt: (beat: number) => number, beats: number, jitterMs = 0, seed = 1) {
  const random = rng(seed);
  const f = new ClockFollower();
  const sync = new SyncRegulator();
  let t = 0;
  let daw = 0;
  let nextTick = 0;
  // Player-Modell
  let playing = false;
  let pos = 0;
  let tempo = 120;
  let ramp: { from: number; to: number; t0: number; t1: number } | null = null;
  const playerTempo = (now: number) => {
    if (!ramp) return tempo;
    if (now >= ramp.t1) return ramp.to;
    return ramp.from + ((ramp.to - ramp.from) * (now - ramp.t0)) / (ramp.t1 - ramp.t0);
  };
  const setTempo = (bpm: number, rampS: number, now: number) => {
    const cur = playerTempo(now);
    ramp = rampS > 0 ? { from: cur, to: bpm, t0: now, t1: now + rampS * 1000 } : null;
    tempo = bpm;
  };
  let seeks = 0;
  let maxDiff = 0;
  let maxTempoStep = 0;
  let lastSet: number | null = null;
  const settle = 6; // Beats bis zur Messung (erste Schätzung, Einschwingen)
  f.start(0);
  const DT = 0.25;
  for (; daw < beats; t += DT) {
    if (playing) pos += (playerTempo(t) * DT) / 60000;
    daw += (tempoAt(daw) * DT) / 60000;
    if (daw * 24 < nextTick) continue;
    nextTick++;
    const ts = t + (random() * 2 - 1) * jitterMs;
    const cmds = f.tick(ts);
    const hasSync = cmds.some((c) => c.type === "sync");
    for (const c of cmds) {
      if (c.type === "start") {
        playing = true;
        pos = c.position;
        setTempo(c.bpm ?? 120, 0, t);
        sync.reset();
      } else if (c.type === "tempo" && !hasSync) {
        if (playing) setTempo(sync.tempo(f.syncBpm ?? c.bpm), 0.2, t);
      } else if (c.type === "sync" && playing) {
        const r = sync.regulate(pos, c.position, f.syncBpm ?? f.bpm ?? 120);
        if (r.type === "seek") {
          if (c.position > settle) seeks++;
          pos = r.position;
          sync.reset();
        } else {
          if (lastSet !== null && c.position > settle) maxTempoStep = Math.max(maxTempoStep, Math.abs(r.bpm - lastSet) / lastSet);
          lastSet = r.bpm;
          setTempo(r.bpm, 0, t);
        }
        if (c.position > settle) maxDiff = Math.max(maxDiff, Math.abs(pos - c.position));
      }
    }
  }
  return { seeks, maxDiff, maxTempoStep };
}

const rampTempo = (from: number, to: number, start: number, length: number) => (b: number) =>
  b <= start ? from : b >= start + length ? to : from + ((to - from) * (b - start)) / length;

describe("Nachregelung in geschlossener Schleife", () => {
  const cases: [string, (b: number) => number, number][] = [
    ["konstant 120", () => 120, 40],
    ["100 → 140 über 32 Beats", rampTempo(100, 140, 8, 32), 56],
    ["100 → 140 über 64 Beats", rampTempo(100, 140, 8, 64), 88],
    ["Ritardando 120 → 60 über 16 Beats", rampTempo(120, 60, 8, 16), 36],
    ["Accelerando 60 → 120 über 16 Beats", rampTempo(60, 120, 8, 16), 36],
  ];
  for (const [name, tempoAt, beats] of cases) {
    it(`folgt ohne harte Sprünge, Abweichung < 0,1 Beat: ${name}`, () => {
      for (const [jitter, seed] of [[0, 1], [2, 5], [2, 9]]) {
        const r = closedLoop(tempoAt, beats, jitter, seed);
        expect(r.seeks, `${name}, Zittern ${jitter}`).toBe(0);
        expect(r.maxDiff, `${name}, Zittern ${jitter}`).toBeLessThan(0.1);
      }
    });
  }
});

describe("elapsedAt: Beats seit dem ersten Tick für frühere Zeitstempel", () => {
  const TICK = 60000 / 120 / 24;
  /** DAW-Start ohne Clock im Stillstand: „start“ erst mit der ersten Tempo-Schätzung (nach mehreren Ticks). */
  function startedLate(): { f: ClockFollower; first: number; startTick: number } {
    const f = new ClockFollower();
    f.receive({ type: "start" }, 0);
    let startTick = -1;
    for (let k = 0; k < 48 && startTick < 0; k++) {
      if (f.receive({ type: "clock" }, 1 + k * TICK).some((c) => c.type === "start")) startTick = k;
    }
    return { f, first: 1, startTick };
  }

  it("„start“ kommt erst einige Ticks nach dem ersten (Ausgangslage: Töne davor gingen verloren)", () => {
    const { f, startTick } = startedLate();
    expect(startTick).toBeGreaterThan(0);
    expect(f.elapsed).toBeCloseTo(startTick / 24, 9);
  });

  it("bildet Zeitstempel zwischen dem ersten Tick und jetzt auf die Laufzeit ab (zwischen Ticks interpoliert)", () => {
    const { f, first, startTick } = startedLate();
    expect(f.elapsedAt(first)).toBe(0);
    expect(f.elapsedAt(first + 2.5 * TICK)).toBeCloseTo(2.5 / 24, 9);
    expect(f.elapsedAt(first + startTick * TICK)).toBeCloseTo(f.elapsed, 9);
  });

  it("vor dem ersten Tick: negativ im Clock-Tempo (ein dort angeschlagener, gehaltener Ton zählt ab dem Einsatz)", () => {
    const { f, first } = startedLate();
    expect(f.elapsedAt(first - 0.5 * TICK)).toBeCloseTo(-0.5 / 24, 2);
    expect(f.elapsedAt(first - 500)!).toBeLessThan(-0.9);
  });

  it("hinter dem letzten Tick höchstens bis zum nächsten fortgeschrieben (wie die Aufnahme-Zeitbasis)", () => {
    const { f, first, startTick } = startedLate();
    const last = first + startTick * TICK;
    expect(f.elapsedAt(last + TICK / 2)).toBeCloseTo(f.elapsed + 0.5 / 24, 6);
    expect(f.elapsedAt(last + 10 * TICK)).toBeCloseTo(f.elapsed + 1 / 24, 9);
  });

  it("Clock im Stillstand vor dem Start: frühere Ticks gehören nicht zum Lauf", () => {
    const f = new ClockFollower();
    for (let k = 0; k < 30; k++) f.receive({ type: "clock" }, k * TICK);
    const startAt = 30 * TICK - TICK / 2;
    f.receive({ type: "start" }, startAt);
    f.receive({ type: "clock" }, 30 * TICK);
    f.receive({ type: "clock" }, 31 * TICK);
    expect(f.elapsedAt(29 * TICK)!).toBeLessThan(0);
    expect(f.elapsedAt(30 * TICK)).toBe(0);
    expect(f.elapsedAt(30.5 * TICK)).toBeCloseTo(0.5 / 24, 9);
  });

  it("ohne laufende Clock: null", () => {
    const f = new ClockFollower();
    expect(f.elapsedAt(100)).toBeNull();
    f.receive({ type: "start" }, 0);
    expect(f.elapsedAt(100)).toBeNull();
  });
});
