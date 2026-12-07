import { describe, expect, it, vi } from "vitest";
import { presetCopy } from "./pattern/presets";
import { ctx } from "./testing/toneTicks";
import { makeChord } from "./theory";
import type { Pattern } from "./pattern/model";

// Pattern-Schalter am Browser-Synth (echter padService + echter SynthSink) mit nachgebildeten Tone-Ticks: Kontext-Timer
// feuern nur alle ≈ 50 ms (je Phase verschieden), der Dienst pumpt zusätzlich alle 15 ms über window.setInterval. Nach
// dem allOff der Wiedergabe (Neustart) schlägt der Dienst offene Töne bei Tone.now() + 0,01 neu an; kommt das Loslassen
// bzw. ein Legato-Wechsel ≥ 11 ms danach, wurde dessen Release im SynthSink vor dem noch nicht gefeuerten Anschlag
// ausgeführt und verpuffte – der Ton hing (Messfall: „hold“, Phase 0, Neustart 0,5, Loslassen 0,512 → 60/64/67 hängen).
// Erwartung über alle Fälle: kein hängender Ton.
const h = vi.hoisted(() => ({
  hook: null as null | (() => void),
  sink: null as null | { noteOn(m: number, v: number, t: number): void; noteOff(m: number, t: number): void; allOff(): void },
  project: { bpm: 120, defaultPattern: null as unknown, seed: 7, barMap: [] as unknown[] },
}));

vi.mock("tone", async () => (await import("./testing/toneTicks")).toneMock());
vi.mock("./clockService.svelte", () => ({ clockBpm: () => null, clockPositionAtAudio: () => null }));
vi.mock("./services.svelte", () => ({
  exportState: { rendering: false },
  onAfterAllOff: (fn: () => void) => void (h.hook = fn),
  player: { bpm: null, playing: false, positionAt: () => 0 },
  scheduleNote: (ev: { midi: number; velocity: number; type: "on" | "off" }, t: number) => {
    if (ev.type === "on") h.sink!.noteOn(ev.midi, ev.velocity, t);
    else h.sink!.noteOff(ev.midi, t);
    return true;
  },
  strumBlocks: () => false,
  templatePreview: { id: null },
}));
vi.mock("./store/project.svelte", () => ({ DEFAULT_BPM: 120, clampBpm: (b: number) => b, project: h.project }));

vi.useFakeTimers({ now: 0 });
const { SynthSink } = await import("./audio/synth");
const pad = await import("./padService.svelte");

const C = makeChord("C", "maj");
const C7 = makeChord("C", "7");

/** Pattern-Vorlage, optional mit Humanize. */
function pattern(id: string, humanize = false): Pattern {
  const p = presetCopy(id);
  if (humanize) p.humanize = { timingMs: 15, velocityPct: 20 };
  return p;
}

const PATTERNS: [string, boolean][] = [
  ["hold", false],
  ["quarters", false],
  ["eighths", false],
  ["arpUp16", false],
  ["popStrum", false],
  ["eighths", true],
  ["popStrum", true],
];
const PHASES = [0, 0.013, 0.027, 0.041];
const RESTARTS = [0.5, 0.737, 1.013];
const DELAYS = Array.from({ length: 16 }, (_, i) => i * 0.007); // 0 … 105 ms nach dem Neustart

/** Vitest-Zeit (ms) = Audiozeit; die Zeit läuft über alle Fälle nur vorwärts (der Dienst behält seine Uhr). */
let vt = 0;
function runTo(to: number): void {
  const target = Math.round(to * 1000);
  while (vt < target) {
    const next = Math.min(target, (Math.floor(vt / 15) + 1) * 15);
    ctx.advance(next / 1000);
    vi.advanceTimersByTime(next - vt);
    vt = next;
  }
}

/**
 * Die ganze Matrix; `hidden`: Dokument verborgen (Fenster hinter der DAW) – der Dienst gibt dann 120 ms statt 40 ms im
 * Voraus aus, mehr als der Lookahead (100 ms) und bis über den Neu-Anschlag (Tone.now() + 10 ms) hinaus.
 */
function matrix(hidden: boolean): { runs: number; hung: string[]; silent: string[] } {
  const doc = globalThis as { document?: unknown };
  const before = doc.document;
  doc.document = { hidden };
  try {
    return run();
  } finally {
    doc.document = before;
  }
}

function run(): { runs: number; hung: string[]; silent: string[] } {
    const hung: string[] = [];
    const silent: string[] = [];
    let runs = 0;
    let base = 0;
    for (const [id, humanize] of PATTERNS) {
      for (const phase of PHASES) {
        for (const restart of RESTARTS) {
          for (const d of DELAYS) {
            for (const action of ["Loslassen", "Wechsel"] as const) {
              base = Math.ceil(vt / 1000) + 5;
              runTo(base);
              ctx.reset(base, phase);
              const sink = new SynthSink("keys", {} as never);
              h.sink = sink;
              h.project.defaultPattern = pattern(id, humanize);
              pad.padOn(C, 0.9);
              runTo(base + restart);
              sink.allOff(); // Player.halt: allOff, danach afterAllOff
              h.hook?.();
              runTo(base + restart + d);
              if (action === "Wechsel") {
                pad.padOn(C7, 0.9);
                runTo(base + restart + d + 0.3);
                // „Liegend“: nach dem Wechsel klingt genau der neue Akkord (gemeinsame Töne einmal)
                if (id === "hold" && ctx.sounding().join(" ") !== "60 64 67 70") {
                  silent.push(`Phase ${phase} Neustart ${restart} +${Math.round(d * 1000)} ms: ${ctx.sounding().join(" ")}`);
                }
              }
              pad.padOff();
              runTo(base + restart + d + 1.5);
              const left = ctx.sounding();
              if (left.length || pad.padActive()) {
                hung.push(`${id}${humanize ? "+H" : ""} Phase ${phase} Neustart ${restart} +${Math.round(d * 1000)} ms ${action}: ${left.join(" ")}`);
              }
              pad.reset();
              runs++;
            }
          }
        }
      }
    }
  return { runs, hung, silent };
}

describe("Pattern-Schalter am Browser-Synth: Neustart, danach Loslassen bzw. Wechsel", () => {
  for (const hidden of [false, true]) {
    it(`kein hängender Ton (und nach dem Wechsel klingt der neue Akkord) über Patterns × Tick-Phasen × Neustart-Zeitpunkte × Abstände${hidden ? " – Dokument verborgen" : ""}`, { timeout: 60_000 }, () => {
      const { runs, hung, silent } = matrix(hidden);
      expect(runs).toBe(PATTERNS.length * PHASES.length * RESTARTS.length * DELAYS.length * 2);
      expect(hung).toEqual([]);
      expect(silent).toEqual([]);
    });
  }
});
