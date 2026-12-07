import { describe, expect, it, vi } from "vitest";
import { presetCopy } from "./pattern/presets";
import { makeChord } from "./theory";
import type { Pattern } from "./pattern/model";

// Pattern-Schalter bei verborgenem Dokument (Fenster hinter der DAW, Ton nur über MIDI-Out): Der Dienst gibt dann
// 120 ms statt 40 ms im Voraus aus – mehr als der Lookahead (100 ms), also bis über den Neu-Anschlag
// (Tone.now() + 10 ms) hinaus. Zeitleiste der ausgegebenen Noten wie in padService.timeline.test.ts (Attrappen:
// Tone.immediate() = h.now, Tone.now() = h.now + 0,1, Pump per Fake-Timer alle 15 ms), 120 BPM; die Zeit läuft über
// alle Fälle nur vorwärts im ms-Raster (der Dienst behält Uhr und Ausgabe-Ende), Startphasen verschieden – so entstehen
// Zeiten, die nur um Rundungsfehler neben dem Ende des ausgegebenen Fensters liegen.
//   - Ein schon ausgegebenes Off knapp vor dem Fensterende galt für PadPattern (Vergleich mit EPS) als noch in der
//     Warteschlange: der Ton wurde neu angeschlagen und bekam nie ein Off. Ebenso nahm ein Loslassen bzw. Wechsel am
//     Fensterende ein schon ausgegebenes On „zurück“ und verwarf dessen Off.
//   - Ohne `clear()` (Browser ohne MIDIOutput.clear; ebenso der Stumm-Schalter „Akkorde“ über partOff) treffen ausgegebene, noch nicht fällige Nachrichten nach dem
//     allOff noch ein; für Note-Ons sendet MIDI-Out direkt dahinter ein Off. Lag der Neu-Anschlag vor dem Ende des
//     ausgegebenen Fensters, beendete dieses Off den neu angeschlagenen Ton sofort.
const h = vi.hoisted(() => ({
  now: 0,
  log: [] as { t: number; type: "on" | "off" | "allOff"; midi: number; byAllOff?: boolean; struck?: boolean }[],
  hook: null as null | (() => void),
  player: { bpm: null as number | null, playing: false, positionAt: () => 0 },
  project: { bpm: 120, defaultPattern: null as unknown, seed: 7, barMap: [] as unknown[] },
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
  player: h.player,
  scheduleNote: (ev: { midi: number; type: "on" | "off" }, t: number) => {
    h.log.push({ t, type: ev.type, midi: ev.midi });
    return true;
  },
  strumBlocks: () => false,
  templatePreview: { id: null },
}));
vi.mock("./store/project.svelte", () => ({ DEFAULT_BPM: 120, clampBpm: (b: number) => b, project: h.project }));

vi.useFakeTimers({ now: 0 });
const pad = await import("./padService.svelte");

const C = makeChord("C", "maj");
const C7 = makeChord("C", "7");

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
const PHASES = Array.from({ length: 15 }, (_, i) => i / 1000); // Startphase gegen das 15-ms-Raster des Pumpens
const RESTARTS = Array.from({ length: 8 }, (_, i) => 0.3 + i * 0.0937);
const DELAYS = Array.from({ length: 8 }, (_, i) => i * 0.014); // 0 … 98 ms nach dem Neustart

/** Vitest-Zeit (ms, ganzzahlig) = Audiozeit; Pump alle 15 ms wie in der App (window.setInterval). */
let vt = 0;
function runTo(to: number): void {
  const target = Math.round(to * 1000);
  while (vt < target) {
    const next = Math.min(target, (Math.floor(vt / 15) + 1) * 15);
    h.now = next / 1000; // vor dem Timer: der Pump sieht die aktuelle Zeit (Fensterende = jetzt + 0,12)
    vi.advanceTimersByTime(next - vt);
    vt = next;
  }
}

/**
 * allOff der Wiedergabe an MIDI-Out, danach afterAllOff (Neu-Anschlag). Mit `clear()`: noch nicht Fälliges entfällt,
 * offene Töne enden sofort. Ohne: Note-Off sofort für jeden Ton, dessen letzte Nachricht ein Note-On war (auch ein
 * noch nicht fälliges), und je Ton mit noch nicht fälliger letzter Nachricht ein Off zu deren Zeitstempel (dahinter
 * ausgegeben); „All Notes Off“ sofort. So verhält sich auch der Stumm-Schalter „Akkorde“ (partOff verwirft nie, danach
 * ebenfalls afterAllOff). Die Neu-Anschläge werden markiert.
 */
function restart(clear: boolean): void {
  if (clear) h.log = h.log.filter((e) => e.t <= h.now);
  else {
    const last = new Map<number, { t: number; type: string }>();
    for (const e of h.log) if (e.type !== "allOff") last.set(e.midi, e);
    for (const [midi, e] of last) {
      if (e.type === "on") h.log.push({ t: h.now, type: "off", midi, byAllOff: true });
    }
    for (const [midi, e] of last) if (e.t > h.now) h.log.push({ t: e.t, type: "off", midi, byAllOff: true });
  }
  h.log.push({ t: h.now, type: "allOff", midi: -1 });
  const from = h.log.length;
  h.hook?.();
  for (const e of h.log.slice(from)) e.struck = true;
}

/**
 * Klang je Tonhöhe in zeitlicher Reihenfolge (gleiche Zeit: Reihenfolge der Ausgabe). `counting`: Klangerzeuger mit
 * Stimmenzählung, sonst DAW-Synth ohne (das erste Off beendet die Tonhöhe, ein zweites On schlägt neu an). Liefert die
 * am Ende noch klingenden Tonhöhen und die neu angeschlagenen Töne, die ein Off des allOff beendet hat (auch nach
 * einem noch unterwegs befindlichen zweiten On derselben Tonhöhe).
 */
function sound(counting: boolean): { hanging: number[]; cut: number[] } {
  const events = h.log.map((e, i) => ({ ...e, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  const open = new Map<number, { n: number; struck: boolean }>();
  const cut: number[] = [];
  for (const e of events) {
    if (e.type === "allOff") {
      open.clear();
    } else if (e.type === "on") {
      const o = open.get(e.midi);
      if (o && counting) o.n++;
      else open.set(e.midi, { n: 1, struck: !!e.struck || !!o?.struck });
    } else {
      const o = open.get(e.midi);
      if (o && counting && o.n > 1) o.n--;
      else if (o) {
        if (e.byAllOff && o.struck) cut.push(e.midi);
        open.delete(e.midi);
      }
    }
  }
  return { hanging: [...open.keys()].sort(), cut };
}

describe("Pattern-Schalter bei verborgenem Dokument: Neustart, danach Loslassen bzw. Wechsel (MIDI-Out)", () => {
  it("kein hängender Ton, neu angeschlagene Töne nicht sofort beendet – mit/ohne clear(), mit/ohne Stimmenzählung", { timeout: 60_000 }, () => {
    const doc = globalThis as { document?: unknown };
    const before = doc.document;
    doc.document = { hidden: true };
    const hung: string[] = [];
    const cut: string[] = [];
    let runs = 0;
    try {
      for (const clear of [true, false]) {
        for (const [id, humanize] of PATTERNS) {
          for (const phase of PHASES) {
            for (const restartAt of RESTARTS) {
              for (const d of DELAYS) {
                for (const action of ["Loslassen", "Wechsel"] as const) {
                  const base = Math.ceil(vt / 1000) + 5;
                  runTo(base + phase);
                  h.log = [];
                  h.project.defaultPattern = pattern(id, humanize);
                  pad.padOn(C, 0.9);
                  runTo(base + restartAt);
                  restart(clear);
                  runTo(base + restartAt + d);
                  if (action === "Wechsel") {
                    pad.padOn(C7, 0.9);
                    runTo(base + restartAt + d + 0.3);
                  }
                  pad.padOff();
                  runTo(base + restartAt + d + 1.5);
                  const name = `${clear ? "clear" : "ohne clear"} ${id}${humanize ? "+H" : ""} Phase ${phase} Neustart ${restartAt} +${Math.round(d * 1000)} ms ${action}`;
                  for (const counting of [false, true]) {
                    const s = sound(counting);
                    const tag = `${name}${counting ? " (Stimmenzählung)" : ""}`;
                    if (s.hanging.length || pad.padActive()) hung.push(`${tag}: ${s.hanging.join(" ")}`);
                    if (s.cut.length) cut.push(`${tag}: ${s.cut.join(" ")}`);
                  }
                  pad.reset();
                  runs++;
                }
              }
            }
          }
        }
      }
    } finally {
      doc.document = before;
    }
    expect(runs).toBe(2 * PATTERNS.length * PHASES.length * RESTARTS.length * DELAYS.length * 2);
    expect({ hung, cut }).toEqual({ hung: [], cut: [] });
  });

  // Ausgegebenes ist mit dem Tempo seiner Ausgabe auf Audiozeit abgebildet. Ein Tempowechsel (Nachregelung, Clock, nach
  // dem Stopp das Projekt- statt des Transport-Tempos) setzte den Anker der Pad-Uhr auf jetzt: Spätere Ereignisse bis
  // zum Fensterende landeten anders – ein Off vor seinem schon ausgegebenen On (mit Stimmenzählung hängt der Ton), und
  // der Neu-Anschlag lag vor schon ausgegebenen Ons (ohne clear() sofort beendet).
  const TEMPI: [number, number][] = [[60, 240], [240, 60], [90, 120], [120, 90]];
  const AT = Array.from({ length: 40 }, (_, i) => 0.3 + i * 0.0213);

  function withHidden(fn: () => void): void {
    const doc = globalThis as { document?: unknown };
    const before = doc.document;
    doc.document = { hidden: true };
    try {
      fn();
    } finally {
      doc.document = before;
      h.player.bpm = null;
    }
  }

  it("Tempowechsel während des Haltens: kein Off vor seinem On (kein hängender Ton)", { timeout: 60_000 }, () => {
    const hung: string[] = [];
    withHidden(() => {
      for (const id of ["arpUp16", "quarters", "popStrum", "hold"]) {
        for (const [from, to] of TEMPI) {
          for (const at of AT) {
            const base = Math.ceil(vt / 1000) + 5;
            runTo(base);
            h.log = [];
            h.player.bpm = from;
            h.project.defaultPattern = pattern(id);
            pad.padOn(C, 0.9);
            runTo(base + at);
            h.player.bpm = to;
            runTo(base + at + 0.5);
            pad.padOff();
            runTo(base + at + 2);
            for (const counting of [false, true]) {
              const s = sound(counting);
              if (s.hanging.length || pad.padActive()) hung.push(`${id} ${from} → ${to} @${at.toFixed(4)}${counting ? " (Stimmenzählung)" : ""}: ${s.hanging.join(" ")}`);
            }
            pad.reset();
          }
        }
      }
    });
    expect(hung).toEqual([]);
  });

  it("anderes Tempo nach dem Stopp: Neu-Anschlag hinter allem schon Ausgegebenen (ohne clear() nicht sofort beendet)", { timeout: 60_000 }, () => {
    const found: string[] = [];
    withHidden(() => {
      for (const id of ["arpUp16", "quarters", "popStrum", "hold"]) {
        for (const [from, to] of TEMPI) {
          for (const at of AT) {
            const base = Math.ceil(vt / 1000) + 5;
            runTo(base);
            h.log = [];
            h.player.bpm = from; // Transport-Tempo der Wiedergabe
            h.project.defaultPattern = pattern(id);
            pad.padOn(C, 0.9);
            runTo(base + at);
            h.player.bpm = to; // Player.halt: nicht mehr playing – das Tempo kommt nun von Clock bzw. Projekt
            restart(false);
            runTo(base + at + 0.5);
            pad.padOff();
            runTo(base + at + 2);
            for (const counting of [false, true]) {
              const s = sound(counting);
              const tag = `${id} ${from} → ${to} @${at.toFixed(4)}${counting ? " (Stimmenzählung)" : ""}`;
              if (s.hanging.length || pad.padActive()) found.push(`${tag} hängt: ${s.hanging.join(" ")}`);
              if (s.cut.length) found.push(`${tag} beendet: ${s.cut.join(" ")}`);
            }
            pad.reset();
          }
        }
      }
    });
    expect(found).toEqual([]);
  });
});
