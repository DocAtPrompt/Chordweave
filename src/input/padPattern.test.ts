import { describe, expect, it } from "vitest";
import { presetCopy } from "../pattern/presets";
import { makePattern, makeSteps } from "../pattern/model";
import { NOTE_GAP, type ScheduledNote } from "../transport/events";
import { makeChord } from "../theory";
import { PadPattern, alignPadStart } from "./padPattern";

const C = makeChord("C", "maj"); // 60 64 67
const F = makeChord("F", "maj"); // 65 69 72
const opts = { bpm: 120, seed: 1 };
const r = (x: number) => Math.round(x * 1e6) / 1e6;
const ons = (n: ScheduledNote[]) => n.filter((x) => x.type === "on");
const offs = (n: ScheduledNote[]) => n.filter((x) => x.type === "off");
const times = (n: ScheduledNote[]) => [...new Set(n.map((x) => r(x.time)))];
const midis = (n: ScheduledNote[]) => n.map((x) => x.midi);

describe("PadPattern", () => {
  it("spielt die Schritte des Patterns im Takt ab dem Start (Viertel)", () => {
    const p = new PadPattern(presetCopy("quarters"), opts);
    expect(p.start(C, 1, 10)).toEqual({ notes: [], cancel: [] });
    const got = p.advance(12);
    expect(times(ons(got))).toEqual([10, 11]);
    expect(times(offs(got))).toEqual([r(11 - NOTE_GAP), r(12 - NOTE_GAP)]);
    expect(midis(ons(got)).slice(0, 3)).toEqual([60, 64, 67]);
    // Offs vor Ons gleicher Zeit, zeitlich sortiert
    expect(got.map((x) => x.time)).toEqual([...got.map((x) => x.time)].sort((a, b) => a - b));
  });
  it("skaliert die Pattern-Velocities mit der Trigger-Velocity", () => {
    const p = new PadPattern(presetCopy("quarters"), opts);
    p.start(C, 0.5, 0);
    const got = ons(p.advance(1.5));
    expect(got[0].velocity).toBeCloseTo(0.45, 6); // Schritt 0: 0,9 × 0,5
    expect(got[3].velocity).toBeCloseTo(0.4, 6); // Schritt 4: 0,8 × 0,5
  });
  it("liefert in kleinen Fenstern dieselben Ereignisse wie in einem großen", () => {
    for (const id of ["eighths", "bossa", "arpUpDown8", "popStrum", "hold"]) {
      const pattern = { ...presetCopy(id), swing: 0.3, humanize: { timingMs: 10, velocityPct: 10 } };
      const a = new PadPattern(pattern, opts);
      const b = new PadPattern(pattern, opts);
      a.start(C, 0.9, 3.3, 3);
      b.start(C, 0.9, 3.3, 3);
      const whole = a.advance(300);
      const parts: ScheduledNote[] = [];
      for (let t = 3.3; t < 300; t += 0.37) parts.push(...b.advance(Math.min(300, t + 0.37)));
      expect(parts, id).toEqual(whole);
    }
  });
  it("hält beim Liegend-Pattern bis zum Loslassen und löst dann alle Töne", () => {
    const p = new PadPattern(presetCopy("hold"), opts);
    p.start(C, 1, 0);
    const got = p.advance(100);
    expect(got.map((x) => [x.time, x.type])).toEqual([[0, "on"], [0, "on"], [0, "on"]]);
    expect(p.release(50)).toEqual({
      notes: [60, 64, 67].map((midi) => ({ time: 50, midi, velocity: 0, type: "off" })),
      cancel: [],
    });
    expect(p.active).toBe(false);
    expect(p.advance(200)).toEqual([]);
  });
  it("hält Liegend auch in kleinen Fenstern über viele Horizont-Verdopplungen bis zum Loslassen", () => {
    for (const id of ["hold", "whole"]) {
      const p = new PadPattern(presetCopy(id), opts);
      p.start(C, 1, 0);
      const got: ScheduledNote[] = [];
      for (let t = 0.1; t <= 500 + 1e-9; t += 0.1) got.push(...p.advance(t));
      if (id === "hold") expect(offs(got), id).toEqual([]);
      else {
        // Ganze: jeder Takt neu angeschlagen, Offs nur kurz vor dem nächsten Anschlag
        for (const o of offs(got)) expect(r(o.time % 4), `${id} Off @ ${o.time}`).toBe(r(4 - NOTE_GAP));
        expect(ons(got).length, id).toBe(3 * 125);
      }
      const rel = p.release(499);
      expect(rel.notes.map((x) => x.midi).sort(), id).toEqual([60, 64, 67]);
    }
  });
  it("nennt die bis zu einem Zeitpunkt angeschlagenen, noch offenen Töne (Neuanschlag nach dem Stopp der Wiedergabe)", () => {
    const hold = new PadPattern(presetCopy("hold"), opts);
    hold.start(C, 0.5, 0);
    hold.advance(30);
    expect(hold.soundingAt(25)).toEqual([60, 64, 67].map((midi) => ({ midi, velocity: 0.4 }))); // 0,8 × 0,5
    const p = new PadPattern(presetCopy("eighths"), opts);
    p.start(C, 1, 0);
    p.advance(1.1);
    expect(p.soundingAt(0.6).map((x) => x.midi)).toEqual([60, 64, 67]);
    expect(p.soundingAt(0.99)).toEqual([]); // 0,5 schon aus, 1,0 noch nicht ausgegeben
    expect(p.soundingAt(1.05).map((x) => x.midi)).toEqual([60, 64, 67]);
    p.release(1.05);
    expect(p.soundingAt(1.05)).toEqual([]);
  });
  it("nennt mit `through` nur Töne, die auch danach noch klingen (kein Neu-Anschlag vor dem eigenen Ende)", () => {
    const p = new PadPattern(presetCopy("quarters"), opts);
    p.start(C, 1, 0);
    p.advance(1.2);
    // Off @0,98 vor dem Neu-Anschlag @1,04: kein Neu-Anschlag (sonst schnitte sein Off den nächsten Schritt ab)
    expect(p.soundingAt(0.97, 1.04)).toEqual([]);
    expect(p.soundingAt(0.97, 0.97).map((x) => x.midi)).toEqual([60, 64, 67]);
    expect(p.soundingAt(0.97, 0.98)).toEqual([]); // endet genau beim Neu-Anschlag
    const hold = new PadPattern(presetCopy("hold"), opts);
    hold.start(C, 1, 0);
    hold.advance(2);
    expect(hold.soundingAt(1.5, 1.6).map((x) => x.midi)).toEqual([60, 64, 67]);
  });
  it("spielt Arpeggien in der Reihenfolge des Patterns", () => {
    const p = new PadPattern(presetCopy("arpUp16"), opts);
    p.start(C, 1, 0);
    expect(midis(ons(p.advance(1)))).toEqual([60, 64, 67, 60]);
  });
  it("beginnt bei laufender Wiedergabe auf dem nächsten 16tel passend zur Taktposition", () => {
    expect(alignPadStart(100, null)).toEqual({ at: 100, origin: 100 });
    const { at, origin } = alignPadStart(100, 5.1);
    expect(r(at)).toBe(100.15);
    expect(r(origin)).toBe(94.9);
    expect(alignPadStart(100, 5.25)).toEqual({ at: 100, origin: 94.75 });
    // Achtel: Schritt 21 (ungerade, ohne Anschlag) → Anker auf dem Start, dann Schritt 22
    const p = new PadPattern(presetCopy("eighths"), opts);
    p.start(C, 1, at, origin);
    expect(times(ons(p.advance(101)))).toEqual([100.15, 100.4, 100.9]);
  });
  it("setzt beim Legato-Wechsel an der laufenden Position fort", () => {
    const p = new PadPattern(presetCopy("eighths"), opts);
    p.start(C, 1, 0);
    expect(times(ons(p.advance(1.1)))).toEqual([0, 0.5, 1]);
    const change = p.change(F, 1, 1.2);
    // offene C-Töne (ab 1,0) enden beim Wechsel
    expect(change).toEqual({ notes: [60, 64, 67].map((midi) => ({ time: 1.2, midi, velocity: 0, type: "off" })), cancel: [] });
    const next = p.advance(2.1);
    expect(times(ons(next))).toEqual([1.2, 1.5, 2]);
    expect(midis(ons(next)).slice(0, 3)).toEqual([65, 69, 72]);
  });
  it("wartet beim Legato-Wechsel ohne Anker auf den nächsten Anschlag", () => {
    const p = new PadPattern(presetCopy("offbeat"), opts);
    p.start(C, 1, 0);
    p.advance(1.1);
    p.change(F, 1, 1.2);
    expect(times(ons(p.advance(2)))).toEqual([1.5]);
  });
  it("nimmt beim Loslassen schon geplante Ereignisse nach dem Zeitpunkt zurück", () => {
    const p = new PadPattern(presetCopy("eighths"), opts);
    p.start(C, 1, 0);
    p.advance(1.1); // Vorlauf: plant bis 1,1
    const rel = p.release(0.9);
    expect(rel.notes).toEqual([60, 64, 67].map((midi) => ({ time: 0.9, midi, velocity: 0, type: "off" })));
    expect(rel.cancel.map((x) => [r(x.time), x.type])).toEqual([
      [0.98, "off"], [0.98, "off"], [0.98, "off"], [1, "on"], [1, "on"], [1, "on"],
    ]);
  });
  it("löst beim sofortigen Loslassen nichts aus", () => {
    const p = new PadPattern(presetCopy("quarters"), opts);
    p.start(C, 1, 0);
    expect(p.release(0)).toEqual({ notes: [], cancel: [] });
  });
  it("wechselt nach dem Loslassen mit start neu ab Schritt 1", () => {
    const p = new PadPattern(makePattern("Test", { steps: makeSteps(16, [0, 3]) }), opts);
    p.start(C, 1, 0);
    p.advance(0.5);
    p.release(0.5);
    p.start(F, 1, 2);
    expect(times(ons(p.advance(3)))).toEqual([2, 2.75]);
  });
  it("hinterlässt bei zufälligen Wechseln und Vorlauf keine hängenden Töne (Fuzz)", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const chords = [C, F, makeChord("G", "7"), makeChord("A", "m", { inversion: 1 }), makeChord("D", "m7", { bass: "C" })];
    for (const id of ["eighths", "bossa", "arpUp16", "popStrum", "hold", "whole", "offbeat", "charleston"]) {
      for (let run = 0; run < 20; run++) {
        const p = new PadPattern({ ...presetCopy(id), swing: rand() * 0.5, humanize: { timingMs: rand() * 20, velocityPct: 10 } }, opts);
        const scheduled: ScheduledNote[] = [];
        const apply = (c: { notes: ScheduledNote[]; cancel: ScheduledNote[] }) => {
          for (const x of c.cancel) {
            const i = scheduled.findIndex((y) => y.type === x.type && y.midi === x.midi && Math.abs(y.time - x.time) < 1e-9);
            expect(i, `${id}: Rücknahme ohne Gegenstück`).toBeGreaterThanOrEqual(0);
            scheduled.splice(i, 1);
          }
          scheduled.push(...c.notes);
        };
        let now = rand() * 4;
        apply(p.start(chords[0], 0.8, now, rand() < 0.5 ? now : Math.floor(now)));
        for (let step = 0; step < 30; step++) {
          now += rand() * 0.7;
          scheduled.push(...p.advance(now + 0.1 + rand() * 0.3)); // Vorlauf
          if (rand() < 0.1) {
            // langes Halten in kleinen Fenstern (mehrere Horizont-Verdopplungen)
            for (let k = 0; k < 400; k++) scheduled.push(...p.advance((now += 0.1) + 0.15));
          }
          const roll = rand();
          if (roll < 0.25) apply(p.change(chords[Math.floor(rand() * chords.length)], 0.3 + rand() * 0.7, now));
          else if (roll < 0.35) {
            apply(p.release(now));
            now += rand();
            apply(p.start(chords[Math.floor(rand() * chords.length)], 1, now));
          }
        }
        apply(p.release(now));
        // Jede Tonhöhe: abwechselnd an/aus, am Ende aus
        const sorted = [...scheduled].sort((a, b) => a.time - b.time || (a.type === b.type ? 0 : a.type === "off" ? -1 : 1));
        const depth = new Map<number, number>();
        for (const x of sorted) {
          const d = (depth.get(x.midi) ?? 0) + (x.type === "on" ? 1 : -1);
          expect(d, `${id} Lauf ${run}: ${x.type} ${x.midi} @ ${x.time}`).toBeGreaterThanOrEqual(0);
          expect(d, `${id} Lauf ${run}: doppeltes On ${x.midi} @ ${x.time}`).toBeLessThanOrEqual(1);
          depth.set(x.midi, d);
        }
        expect([...depth.values()].every((d) => d === 0), `${id} Lauf ${run}: hängender Ton`).toBe(true);
      }
    }
  }, 30_000);
  it("bleibt bei Tempowechseln während des Haltens sauber (Strum/Humanize in ms, Fuzz)", () => {
    let seed = 11;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const chords = [C, F, makeChord("G", "7"), makeChord("A", "m", { inversion: 1 })];
    for (const id of ["popStrum", "eighths", "bossa", "arpUp16"]) {
      for (let run = 0; run < 25; run++) {
        const pattern = { ...presetCopy(id), humanize: { timingMs: 5 + rand() * 25, velocityPct: 10 } };
        const p = new PadPattern(pattern, { bpm: 60 + rand() * 120, seed: run, strumBlocks: rand() < 0.5 });
        const scheduled: ScheduledNote[] = [];
        const apply = (c: { notes: ScheduledNote[]; cancel: ScheduledNote[] }) => {
          for (const x of c.cancel) {
            const i = scheduled.findIndex((y) => y.type === x.type && y.midi === x.midi && Math.abs(y.time - x.time) < 1e-9);
            expect(i, `${id}: Rücknahme ohne Gegenstück`).toBeGreaterThanOrEqual(0);
            scheduled.splice(i, 1);
          }
          scheduled.push(...c.notes);
        };
        let now = rand() * 4;
        apply(p.start(chords[0], 0.8, now));
        for (let step = 0; step < 60; step++) {
          now += rand() * 0.3;
          if (rand() < 0.4) p.setBpm(40 + rand() * 200);
          scheduled.push(...p.advance(now + 0.05 + rand() * 0.4));
          if (rand() < 0.1) apply(p.change(chords[Math.floor(rand() * chords.length)], 0.5 + rand() * 0.5, now));
        }
        apply(p.release(now));
        const sorted = [...scheduled].sort((a, b) => a.time - b.time || (a.type === b.type ? 0 : a.type === "off" ? -1 : 1));
        const depth = new Map<number, number>();
        for (const x of sorted) {
          const d = (depth.get(x.midi) ?? 0) + (x.type === "on" ? 1 : -1);
          expect(d, `${id} Lauf ${run}: Off ohne On ${x.midi} @ ${x.time}`).toBeGreaterThanOrEqual(0);
          expect(d, `${id} Lauf ${run}: doppeltes On ${x.midi} @ ${x.time}`).toBeLessThanOrEqual(1);
          depth.set(x.midi, d);
        }
        expect([...depth.values()].every((d) => d === 0), `${id} Lauf ${run}: hängender Ton`).toBe(true);
      }
    }
  });
  it("braucht auch nach langem Halten nicht mehr Arbeit pro Fenster (Horizont verdoppelt, Puffer begrenzt)", () => {
    // Ohne Zeitmessung (flackerte unter Last): Neu-Renderings zählen (Wechsel des Horizonts) und die Größe der für
    // Rücknahmen gemerkten Noten beobachten.
    const p = new PadPattern({ ...presetCopy("eighths"), humanize: { timingMs: 10, velocityPct: 10 } }, opts);
    const inner = p as unknown as { cache: { until: number } | null; planned: unknown[] };
    p.start(C, 1, 0);
    let t = 0;
    let renders = 0;
    let maxPlanned = 0;
    let maxNotes = 0;
    const windows = (n: number) => {
      for (let i = 0; i < n; i++) {
        const before = inner.cache?.until;
        const got = p.advance((t += 0.1));
        if (inner.cache?.until !== before) renders++;
        maxPlanned = Math.max(maxPlanned, inner.planned.length);
        maxNotes = Math.max(maxNotes, got.length);
      }
    };
    // 400 Beats in 0,1-Fenstern: Horizont 16,1 → 32,2 → … → 515 – logarithmisch viele Neu-Renderings.
    windows(4000);
    expect(renders).toBeLessThanOrEqual(8);
    expect(maxPlanned).toBeLessThanOrEqual(80); // ≈ 8 Beats × 6 Noten (KEEP_BEATS)
    expect(maxNotes).toBeLessThanOrEqual(6);

    t = 20000; // sehr lange gehalten (≈ 3 h bei 120 BPM)
    p.advance(t);
    renders = 0;
    maxPlanned = 0;
    maxNotes = 0;
    windows(300);
    expect(renders).toBe(0); // Horizont liegt weit voraus
    expect(maxPlanned).toBeLessThanOrEqual(80);
    expect(maxNotes).toBeLessThanOrEqual(6);
  });
});

describe("PadPattern mit Taktarten", () => {
  const M34 = { num: 3, den: 4 } as const;
  const vel = (n: ScheduledNote[]) => [...new Map(ons(n).map((x) => [r(x.time), r(x.velocity)])).entries()];
  it("frei (ohne Wiedergabe) in der Taktart des Patterns", () => {
    const waltz = makePattern("w", { meter: M34, steps: makeSteps(12, [0, 4, 8], { 0: 0.9, 4: 0.5, 8: 0.5 }) });
    const p = new PadPattern(waltz, opts);
    p.start(C, 1, 10);
    expect(vel(p.advance(16))).toEqual([[10, 0.9], [11, 0.5], [12, 0.5], [13, 0.9], [14, 0.5], [15, 0.5]]);
  });
  it("an der Wiedergabe ausgerichtet: Takte der Timeline-Taktart ab dem letzten Wechsel", () => {
    // Timeline: 4/4-Takt [0, 4), ab 4 in 3/4 (Takte 4, 7, 10 …); Position 8,1 → nächstes 16tel 8,25
    const bars = [
      { start: 0, length: 4, meter: { num: 4, den: 4 } as const, short: false, pulses: [0, 1, 2, 3] },
      { start: 4, length: 3, meter: M34, short: false, pulses: [4, 5, 6] },
      { start: 7, length: 3, meter: M34, short: false, pulses: [7, 8, 9] },
    ];
    const a = alignPadStart(100, 8.1, bars);
    expect(r(a.at)).toBe(100.15);
    expect(r(a.origin)).toBe(95.9); // Abschnittsanfang (Beat 4) auf der Pad-Uhr
    expect(a.meter).toEqual(M34);
    const p = new PadPattern(presetCopy("quarters"), opts);
    p.start(C, 1, a.at, a.origin, a.meter);
    // Taktanfänge der Pad-Uhr bei 95,9 + 3k (Timeline 4, 7, 10): Start = Timeline 8,25 (Schritt 5 → Anker), dann
    // Schritt 8 (100,9), Eins (101,9, betont), Schritt 4, Schritt 8 – der 4/4-Schritt 12 entfällt im 3/4-Takt.
    expect(vel(p.advance(104))).toEqual([[100.15, 0.8], [100.9, 0.85], [101.9, 0.9], [102.9, 0.8], [103.9, 0.85]]);
  });
  it("lange gehalten in 7/8 (Render-Cache): jeder Takt vollständig, keine offenen Töne, „Liegend“ klingt weiter", () => {
    const M78 = { num: 7, den: 8 } as const;
    const p = new PadPattern(presetCopy("quarters"), opts);
    p.start(C, 1, 0, 0, M78);
    const all: ScheduledNote[] = [];
    for (let t = 0.1; t <= 280 + 1e-9; t += 0.1) all.push(...p.advance(t));
    all.push(...p.release(280).notes);
    // 80 Takte zu 3½ Vierteln, je Takt Schritte 0 4 8 12 (Beats 0 1 2 3) – 4 Anschläge à 3 Töne
    expect(ons(all)).toHaveLength(80 * 4 * 3);
    expect(times(ons(all)).slice(0, 6)).toEqual([0, 1, 2, 3, 3.5, 4.5]);
    expect(offs(all)).toHaveLength(ons(all).length);
    const hold = new PadPattern(presetCopy("hold"), opts);
    hold.start(C, 1, 0, 0, M78);
    for (let t = 0.1; t <= 200 + 1e-9; t += 0.1) hold.advance(t);
    expect(hold.soundingAt(200).map((x) => x.midi)).toEqual([60, 64, 67]);
  });
  it("ohne Takt-Abbildung: Schritt 0 bei Beat 0", () => {
    expect(alignPadStart(100, 5.25, [])).toEqual({ at: 100, origin: 94.75 });
  });
});
