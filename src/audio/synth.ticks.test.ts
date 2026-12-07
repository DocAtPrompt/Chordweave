import { describe, expect, it, vi } from "vitest";
import { ctx } from "../testing/toneTicks";
import { RESTRIKE_DELAY, releaseAfter } from "./restrike";

// SynthSink mit nachgebildeten Tone-Ticks (Context.setTimeout feuert nur alle ≈ 50 ms). Nach dem allOff der Wiedergabe
// schlagen Live-Akkorde (restrikeLive) und Mithören (restrikeMonitor) gehaltene Töne bei Tone.now() + 0,01 neu an – im
// SynthSink über einen Kontext-Timer, der erst beim nächsten Tick feuert. Ein Loslassen bzw. Legato-Wechsel ≥ 11 ms
// danach liegt mit seiner Release-Zeit schon im Lookahead und wurde sofort ausgeführt, vor dem Anschlag: der
// VoiceCounter fand keinen offenen Anschlag, das Release verpuffte, der Ton hing. Abläufe wie in services.svelte.ts
// (liveNotesOn/-Off, monitorMelodyOn/-Off, restrikeLive/-Monitor).
vi.mock("tone", async () => (await import("../testing/toneTicks")).toneMock());

const { SynthSink } = await import("./synth");

const PHASES = [0, 0.007, 0.013, 0.021, 0.029, 0.036, 0.044];
const DELAYS = Array.from({ length: 121 }, (_, i) => i / 1000); // 0 … 120 ms nach dem Neustart

/** Alle Kombinationen aus Tick-Phase und Abstand des Loslassens zum Neustart. */
function cases(): { phase: number; d: number }[] {
  return PHASES.flatMap((phase) => DELAYS.map((d) => ({ phase, d })));
}

const RESTART = 0.5;

describe("SynthSink mit Tone-Ticks: Loslassen nach einem Neu-Anschlag", () => {
  it("Live-Akkord: Stopp bei gehaltenem Akkord, Loslassen 0–120 ms danach – kein hängender Ton", () => {
    const hung: string[] = [];
    for (const { phase, d } of cases()) {
      ctx.reset(10, phase);
      const sink = new SynthSink("keys", {} as never);
      const held = new Map<number, number>();
      for (const m of [60, 64, 67]) {
        held.set(m, ctx.audio); // liveNotesOn: Anschlag bei Tone.immediate()
        sink.noteOn(m, 0.8, ctx.audio);
      }
      ctx.advance(10 + RESTART);
      sink.allOff(); // Player.halt
      const t = ctx.now() + RESTRIKE_DELAY; // restrikeLive
      for (const m of held.keys()) {
        sink.noteOn(m, 0.8, t);
        held.set(m, t);
      }
      ctx.advance(10 + RESTART + d);
      for (const [m, at] of held) sink.noteOff(m, releaseAfter(ctx.audio, at)); // liveNotesOff
      ctx.advance(12);
      if (ctx.sounding().length) hung.push(`Phase ${phase}, ${d * 1000} ms: ${ctx.sounding().join(" ")}`);
    }
    expect(hung).toEqual([]);
  });

  it("Live-Akkord: der neu angeschlagene Akkord klingt bis zum Loslassen", () => {
    for (const phase of PHASES) {
      ctx.reset(10, phase);
      const sink = new SynthSink("keys", {} as never);
      sink.noteOn(60, 0.8, ctx.audio);
      ctx.advance(10 + RESTART);
      sink.allOff();
      const t = ctx.now() + RESTRIKE_DELAY;
      sink.noteOn(60, 0.8, t);
      ctx.advance(10 + RESTART + 0.3);
      expect(ctx.sounding(), `Phase ${phase}`).toEqual([60]);
      sink.noteOff(60, releaseAfter(ctx.audio, t));
      ctx.advance(11);
      expect(ctx.sounding(), `Phase ${phase}`).toEqual([]);
    }
  });

  it("Mithören: Legato-Wechsel 0–120 ms nach dem Ende der Begleitung – der vorige Ton hängt nicht, der neue klingt", () => {
    const wrong: string[] = [];
    for (const { phase, d } of cases()) {
      ctx.reset(10, phase);
      const sink = new SynthSink("lead", {} as never);
      let note = { pitch: 72, at: ctx.audio }; // monitorMelodyOn
      sink.noteOn(72, 0.8, ctx.audio);
      ctx.advance(10 + RESTART);
      sink.allOff();
      note = { pitch: 72, at: ctx.now() + RESTRIKE_DELAY }; // restrikeMonitor
      sink.noteOn(72, 0.8, note.at);
      ctx.advance(10 + RESTART + d);
      // monitorMelodyOn(74): der vorige endet nie vor seinem Neu-Anschlag, der neue klingt sofort
      sink.noteOff(note.pitch, releaseAfter(ctx.audio, note.at));
      note = { pitch: 74, at: ctx.audio };
      sink.noteOn(74, 0.8, note.at);
      ctx.advance(11);
      const during = ctx.sounding().join(" ");
      sink.noteOff(note.pitch, releaseAfter(ctx.audio, note.at)); // monitorMelodyOff
      ctx.advance(12);
      const after = ctx.sounding().join(" ");
      if (during !== "74" || after !== "") wrong.push(`Phase ${phase}, ${d * 1000} ms: [${during}] → [${after}]`);
    }
    expect(wrong).toEqual([]);
  });

  it("Loslassen aus einem Kontext-Timer im selben Tick (Pump des Pattern-Schalters): der Anschlag läuft nur einmal", () => {
    // Tone ruft die fälligen Timeouts eines Ticks über eine Kopie auf: der in runPending ausgeführte und gelöschte
    // Anschlags-Timer feuerte sonst danach noch einmal – zwei Stimmen, ein Off, eine hing.
    for (const phase of PHASES) {
      ctx.reset(10, phase);
      const sink = new SynthSink("keys", {} as never);
      ctx.advance(10 + RESTART);
      sink.allOff();
      const t = ctx.now() + RESTRIKE_DELAY;
      sink.noteOn(60, 0.8, t);
      // Pump auf der Kontext-Uhr, angelegt vor dem Anschlags-Timer fällig, feuert im selben Tick davor
      ctx.setTimeout(() => sink.noteOff(60, releaseAfter(ctx.audio, t)), 0);
      ctx.advance(11);
      expect(ctx.sounding(), `Phase ${phase}`).toEqual([]);
      expect(ctx.synths[0].voices.length, `Phase ${phase}`).toBe(1);
    }
  });
});
