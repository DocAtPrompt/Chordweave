import { beforeEach, describe, expect, it, vi } from "vitest";
import { presetCopy } from "./pattern/presets";
import { makeChord } from "./theory";

// Pattern-Schalter, Neu-Anschlag nach dem allOff der Wiedergabe (Stopp, Neustart, Clock-Sprung) als Zeitleiste der
// ausgegebenen Noten. Nach dem allOff schlägt der Dienst offene Pattern-Töne bei Tone.now() + 0,01 neu an; davor
// liegen ≈ 70 ms Warteschlange (Ausgabefenster bis Neu-Anschlag). Attrappen: Tone.immediate() = h.now, Tone.now() =
// h.now + 0,1 (Lookahead), 60 BPM (1 Beat = 1 s), Pump per Fake-Timer (15 ms).
//   - Der nächste Schritt derselben Tonhöhe im Fenster (Off1 und On2 vor dem Neu-Anschlag) wurde von dessen Off (auf
//     hinter den Neu-Anschlag verschoben) nach ≈ 70 ms abgeschnitten – ein DAW-Synth ohne Stimmenzählung beendet eine
//     Tonhöhe beim ersten Off.
//   - Das Off eines gehaltenen, neu angeschlagenen Tons darf nie vor dem Neu-Anschlag liegen (der Ton hinge).
const h = vi.hoisted(() => ({
  now: 0,
  log: [] as { t: number; type: "on" | "off" | "allOff"; midi: number }[],
  hook: null as null | (() => void),
  project: { bpm: 60, defaultPattern: null as unknown, seed: 1, barMap: [] as unknown[] },
}));

vi.mock("tone", () => ({
  immediate: () => h.now,
  now: () => h.now + 0.1,
  getContext: () => ({ setTimeout: () => 0, clearTimeout: () => {} }),
}));
vi.mock("./clockService.svelte", () => ({ clockBpm: () => null, clockPositionAtAudio: () => null }));
vi.mock("./services.svelte", () => ({
  exportState: { rendering: false },
  onAfterAllOff: (fn: () => void) => void (h.hook = fn),
  player: { bpm: null, playing: false, positionAt: () => 0 },
  scheduleNote: (ev: { midi: number; type: "on" | "off" }, t: number) => {
    h.log.push({ t, type: ev.type, midi: ev.midi });
    return true;
  },
  strumBlocks: () => false,
  templatePreview: { id: null },
}));
vi.mock("./store/project.svelte", () => ({ DEFAULT_BPM: 120, clampBpm: (b: number) => b, project: h.project }));

// je Test frisch geladen: der Dienst behält Uhr und Ausgabe-Ende über reset hinaus (in der App läuft die Zeit nur vorwärts)
let pad: typeof import("./padService.svelte");

const C = makeChord("C", "maj"); // 60 64 67
const C7 = makeChord("C", "7"); // 60 64 67 70
const ms = (x: number) => Math.round(x * 1000) / 1000;

/** Pumpt bis `to` (s) in Schritten des Timers. */
function runTo(to: number): void {
  while (h.now < to - 1e-9) {
    h.now = Math.min(to, h.now + 0.015);
    vi.advanceTimersByTime(15);
  }
}

/**
 * allOff der Wiedergabe wie an MIDI-Out (`clear()` verwirft noch nicht Fälliges, offene Töne enden sofort), danach
 * afterAllOff (Neu-Anschlag).
 */
function restart(): void {
  h.log = h.log.filter((e) => e.t <= h.now);
  h.log.push({ t: h.now, type: "allOff", midi: -1 });
  h.hook?.();
}

/**
 * Klang je Tonhöhe in zeitlicher Reihenfolge (gleiche Zeit: Reihenfolge der Ausgabe). `counting`: Klangerzeuger mit
 * Stimmenzählung (Browser-Klang, VoiceCounter: Off ohne offenen Anschlag wirkungslos), sonst DAW-Synth ohne (das erste
 * Off beendet die Tonhöhe, ein zweites On schlägt neu an). Liefert die Klangabschnitte [Beginn, Ende] und die am Ende
 * noch klingenden Tonhöhen.
 */
function sound(counting: boolean): { seg: Record<number, number[][]>; hanging: number[] } {
  const events = h.log.map((e, i) => ({ ...e, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  const seg: Record<number, number[][]> = {};
  const open = new Map<number, { from: number; n: number }>();
  const close = (m: number, t: number) => {
    const o = open.get(m);
    if (o) (seg[m] ??= []).push([ms(o.from), ms(t)]);
    open.delete(m);
  };
  for (const e of events) {
    if (e.type === "allOff") {
      for (const m of [...open.keys()]) close(m, e.t);
    } else if (e.type === "on") {
      const o = open.get(e.midi);
      if (o && counting) o.n++;
      else {
        if (o) close(e.midi, e.t);
        open.set(e.midi, { from: e.t, n: 1 });
      }
    } else {
      const o = open.get(e.midi);
      if (o && counting && o.n > 1) o.n--;
      else close(e.midi, e.t);
    }
  }
  return { seg, hanging: [...open.keys()].sort() };
}

/**
 * Wie restart(), aber MIDI-Out ohne `clear()` (Chrome): noch nicht Fälliges trifft noch ein. Note-Off sofort für jeden
 * Ton, dessen letzte Nachricht ein Note-On war, und je Ton mit noch nicht fälliger letzter Nachricht ein Off zu deren
 * Zeitstempel (nach ihr ausgegeben).
 */
function restartWithoutClear(): void {
  const last = new Map<number, { t: number; type: string }>();
  for (const e of h.log) if (e.type !== "allOff") last.set(e.midi, e);
  for (const [midi, e] of last) if (e.type === "on") h.log.push({ t: h.now, type: "off", midi });
  for (const [midi, e] of last) if (e.t > h.now) h.log.push({ t: e.t, type: "off", midi });
  h.log.push({ t: h.now, type: "allOff", midi: -1 });
  h.hook?.();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  pad = await import("./padService.svelte");
  h.now = 0;
  h.log = [];
});

describe("Pattern-Schalter: Zeitleiste nach dem Neu-Anschlag", () => {
  it("wiederholter Ton im Fenster vor dem Neu-Anschlag wird nicht abgeschnitten (Viertel)", () => {
    h.project.defaultPattern = presetCopy("quarters");
    pad.padOn(C, 1);
    runTo(0.93); // ausgegeben bis 0,97; Off1 @0,98 und On2 @1,0 liegen vor dem Neu-Anschlag @1,04
    restart();
    runTo(2.5);
    pad.padOff(); // Off @2,54 (Ende des ausgegebenen Fensters)
    runTo(3);
    for (const counting of [false, true]) {
      const { seg, hanging } = sound(counting);
      expect(hanging, `Stimmenzählung ${counting}`).toEqual([]);
      for (const m of [60, 64, 67]) {
        // ohne Neu-Anschlag: der nächste Schritt klingt bis zu seinem eigenen Off
        expect(seg[m], `${m}, Stimmenzählung ${counting}`).toEqual([[0, 0.93], [1, 1.98], [2, 2.54]]);
      }
    }
  });

  it("gehaltener Ton nach dem Neustart: neu angeschlagen, Loslassen sofort danach – kein hängender Ton", () => {
    h.project.defaultPattern = presetCopy("hold");
    pad.padOn(C, 1);
    runTo(0.5);
    restart(); // Neu-Anschlag @0,61
    pad.padOff(); // Off @0,54 → hinter den Neu-Anschlag
    runTo(1.5);
    for (const counting of [false, true]) {
      const { seg, hanging } = sound(counting);
      expect(hanging, `Stimmenzählung ${counting}`).toEqual([]);
      for (const m of [60, 64, 67]) expect(seg[m], `${m}`).toEqual([[0, 0.5], [0.61, 0.611]]);
    }
  });

  it("gehaltener Ton nach dem Neustart: klingt weiter bis zum Loslassen", () => {
    h.project.defaultPattern = presetCopy("hold");
    pad.padOn(C, 1);
    runTo(0.5);
    restart();
    runTo(2);
    pad.padOff();
    runTo(3);
    for (const counting of [false, true]) {
      const { seg, hanging } = sound(counting);
      expect(hanging).toEqual([]);
      for (const m of [60, 64, 67]) expect(seg[m], `${m}`).toEqual([[0, 0.5], [0.61, 2.04]]);
    }
  });

  it("Legato-Wechsel vor dem Neu-Anschlag: gemeinsame Töne klingen weiter, kein hängender Ton", () => {
    h.project.defaultPattern = presetCopy("hold");
    pad.padOn(C, 1);
    runTo(0.5);
    restart(); // Neu-Anschlag von 60 64 67 @0,61
    pad.padOn(C7, 1); // Wechsel @0,54: Off der alten Töne und On der neuen liegen vor dem Neu-Anschlag
    runTo(2);
    pad.padOff();
    runTo(3);
    for (const counting of [false, true]) {
      const { seg, hanging } = sound(counting);
      expect(hanging, `Stimmenzählung ${counting}`).toEqual([]);
      // gemeinsame Töne: neu angeschlagen, der Wechsel schlägt knapp dahinter an und klingt bis zum Loslassen
      for (const m of [60, 64, 67]) {
        expect(seg[m].at(-1), `${m}, Stimmenzählung ${counting}`).toEqual([0.611, 2.04]);
      }
      expect(seg[70]).toEqual([[0.54, 2.04]]);
    }
  });

  it("Legato-Wechsel im Fenster, eigenes Off vor dem verschobenen On (arpUp16, C → C7): kein hängender Ton", () => {
    // Neu-Anschlag von 60 @0,9795; der Wechsel @≈0,95 beendet 60 und schlägt 60 neu an – beide rücken auf 0,9805 hinter
    // den Neu-Anschlag, das eigene Off des neuen Ons stand @0,98 davor (DAW-Synth: hängt)
    h.project.defaultPattern = presetCopy("arpUp16");
    pad.padOn(C, 1);
    runTo(0.8695);
    restart();
    pad.padOn(C7, 1);
    runTo(1.6);
    pad.padOff();
    runTo(3);
    for (const counting of [false, true]) {
      expect(sound(counting).hanging, `Stimmenzählung ${counting}`).toEqual([]);
    }
    // jeder Anschlag von 60 endet mit seinem eigenen Off dahinter (nichts abgeschnitten)
    const after = h.log
      .map((e, i) => ({ ...e, i }))
      .filter((e) => e.midi === 60 && e.t > 0.9)
      .sort((a, b) => a.t - b.t || a.i - b.i);
    expect(after.map((e) => e.type)).toEqual(["on", "off", "on", "off"]);
    const [restruck, cutOff, changeOn, ownOff] = after.map((e) => e.t);
    expect(restruck).toBeCloseTo(0.9795, 9);
    expect(cutOff).toBeCloseTo(0.9805, 9);
    expect(changeOn).toBeCloseTo(0.9805, 9);
    expect(ownOff).toBeGreaterThan(changeOn);
    expect(ownOff).toBeCloseTo(0.9815, 9);
  });

  it("verborgenes Dokument, MIDI-Out ohne clear(): Neu-Anschlag erst hinter dem ausgegebenen Fenster (nicht sofort beendet)", () => {
    // 120 ms Vorlauf: beim Neustart @0,885 ist bis 1,005 ausgegeben, das On @1,0 ist schon unterwegs und trifft samt
    // dem Off des allOff (@1,0) noch ein. Ein Neu-Anschlag @0,995 (Tone.now() + 10 ms) läge davor und würde von diesem
    // Off sofort beendet (DAW-Synth ohne Stimmenzählung: Lücke bis zum Loslassen).
    const doc = globalThis as { document?: unknown };
    const before = doc.document;
    doc.document = { hidden: true };
    try {
      h.project.defaultPattern = presetCopy("quarters");
      pad.padOn(C, 1);
      runTo(0.885);
      restartWithoutClear();
      runTo(1.5);
      pad.padOff(); // Off @1,62 (Ende des ausgegebenen Fensters)
      runTo(3);
    } finally {
      doc.document = before;
    }
    for (const counting of [false, true]) {
      const { seg, hanging } = sound(counting);
      expect(hanging, `Stimmenzählung ${counting}`).toEqual([]);
      for (const m of [60, 64, 67]) {
        expect(seg[m], `${m}, Stimmenzählung ${counting}`).toEqual([[0, 0.885], [1, 1], [1.005, 1.62]]);
      }
    }
  });
});
