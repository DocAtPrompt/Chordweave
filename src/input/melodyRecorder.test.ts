import { describe, expect, it } from "vitest";
import type { Meter } from "../meter";
import { barMap, type TimelineItem } from "../store/progression";
import { makeChord } from "../theory";
import { MAX_WAITING, MelodyTake, WaitingNotes, finishMelody, melodyClockTarget, melodyGridPoints, melodyPunch, punchMissed, punchReached, punchStart, type MelodyGridChoice, type RawNote } from "./melodyRecorder";

const M44: Meter = { num: 4, den: 4 };
const M68: Meter = { num: 6, den: 8 };
const M78: Meter = { num: 7, den: 8, groups: [2, 2, 3] };
const raw = (start: number, end: number | null, pitch = 60, velocity = 90): RawNote => ({ start, end, pitch, velocity });
const item = (id: string, beats: number, meter?: Meter): TimelineItem => ({ id, chord: makeChord("C", "maj"), beats, ...(meter ? { meter } : {}) });
/** Folge in einer Taktart (ein Takt) – das Raster setzt sich hinter dem Ende fort. */
const uniform = (m: Meter) => barMap([item("a", m.num * 4 / m.den, m)], m);
const grid = (choice: MelodyGridChoice, m: Meter) => ({ choice, bars: uniform(m) });

describe("Raster der Melodie-Aufnahme", () => {
  it("16tel, Achtel und Zählzeit je Takt der Taktart (absolut ab dem Takt)", () => {
    expect(melodyGridPoints("sixteenth", uniform(M44), 0, 3.75)).toHaveLength(16);
    expect(melodyGridPoints("eighth", uniform(M44), 0, 3.5)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(melodyGridPoints("beat", uniform(M44), 0, 4)).toEqual([0, 1, 2, 3, 4]);
    // 6/8: Zählzeiten sind die punktierten Viertel, 16tel bleiben 0,25 Beat
    expect(melodyGridPoints("beat", uniform(M68), 0, 6)).toEqual([0, 1.5, 3, 4.5, 6]);
    expect(melodyGridPoints("sixteenth", uniform(M68), 0, 2.75)).toHaveLength(12);
  });

  it("Einsatz mitten im Takt: Punkte am echten Takt, der Einsatz selbst ist ein Punkt", () => {
    expect(melodyGridPoints("beat", uniform(M44), 2.5, 6)).toEqual([2.5, 3, 4, 5, 6]);
    // Clock-Start auf ungerader 16tel: Achtel bleiben auf den Achteln des Takts
    expect(melodyGridPoints("eighth", uniform(M44), 0.25, 1.5)).toEqual([0.25, 0.5, 1, 1.5]);
  });

  it("über Taktartwechsel und verkürzte Takte, hinter dem Ende in der letzten Taktart", () => {
    // 4/4 C(4) F(2,5) | 7/8 (2+2+3) G(3,5): Takt 2 verkürzt, Zählzeiten 7/8 bei 0, 1, 2 des Takts
    const bars = barMap([item("a", 4), item("b", 2.5), item("c", 3.5, M78)], M44);
    expect(melodyGridPoints("beat", bars, 3, 14)).toEqual([3, 4, 5, 6, 6.5, 7.5, 8.5, 10, 11, 12, 13.5]);
    expect(melodyGridPoints("eighth", bars, 5.5, 7)).toEqual([5.5, 6, 6.5, 7]);
  });
});

describe("Mitschnitt einstimmig", () => {
  it("ein neuer Ton beendet den klingenden, Loslassen beendet nur den klingenden", () => {
    const take = new MelodyTake();
    take.noteOn(0, 60, 80);
    take.noteOn(1, 62, 80);
    take.noteOff(1.2, 60); // schon beendet: ohne Wirkung
    take.noteOff(1.9, 62);
    expect(take.notes(4)).toEqual([raw(0, 1, 60, 80), raw(1, 1.9, 62, 80)]);
    expect(take.sounding).toBeNull();
  });

  it("gleichzeitig gegriffen: der oberste Ton zählt, in beiden Reihenfolgen", () => {
    const up = new MelodyTake(0.08);
    up.noteOn(0, 60, 70);
    up.noteOn(0.02, 67, 90);
    up.noteOn(0.03, 64, 80);
    up.noteOff(1, 67);
    expect(up.notes(4)).toEqual([raw(0, 1, 67, 90)]);
    const down = new MelodyTake(0.08);
    down.noteOn(0, 67, 90);
    down.noteOn(0.01, 60, 70);
    down.noteOff(0.9, 60); // der ignorierte tiefere Ton beendet nichts
    down.noteOff(1, 67);
    expect(down.notes(4)).toEqual([raw(0, 1, 67, 90)]);
  });

  it("ein klingender Ton endet beim Stopp", () => {
    const take = new MelodyTake();
    take.noteOn(2, 72, 100);
    expect(take.sounding).toBe(72);
    expect(take.notes(3.4)).toEqual([raw(2, 3.4, 72, 100)]);
    expect(take.live()).toEqual([raw(2, null, 72, 100)]);
  });
});

describe("Einsatz und Ende", () => {
  it("mit Auswahl Punch-in/-out, ohne Auswahl ab 0 offen", () => {
    expect(melodyPunch({ start: 4, end: 12 })).toEqual({ from: 4, end: 12 });
    expect(melodyPunch(null)).toEqual({ from: 0, end: null });
  });

  it("mit Clock: ersetzt nur innerhalb der Auswahl, davor Vorlauf", () => {
    expect(melodyPunch({ start: 4, end: 12 }, 2)).toEqual({ from: 2, end: 12, replaceFrom: 4 });
    expect(melodyPunch({ start: 4, end: 12 }, 4)).toEqual({ from: 4, end: 12 });
    expect(melodyPunch({ start: 4, end: 12 }, 6)).toEqual({ from: 6, end: 12 });
    expect(melodyPunch(null, 6)).toEqual({ from: 6, end: null });
    // Song Position vor 0 zählt als 0; liegt die Auswahl dort, gibt es keinen Vorlauf
    expect(melodyPunch({ start: 0, end: 4 }, -1)).toEqual({ from: 0, end: 4 });
    // DAW startet am oder hinter dem Ende der Auswahl: verpasst
    expect(melodyPunch({ start: 4, end: 12 }, 12)).toEqual({ from: 12, end: 12 });
    expect(punchMissed(melodyPunch({ start: 4, end: 12 }, 16))).toBe(true);
    expect(punchMissed(melodyPunch({ start: 4, end: 12 }, 2))).toBe(false);
    expect(punchMissed(melodyPunch(null, 16))).toBe(false);
    expect(punchMissed(melodyPunch({ start: 4, end: 12 }))).toBe(false);
    expect(punchStart(melodyPunch({ start: 4, end: 12 }, 2))).toBe(4);
    expect(punchStart(melodyPunch({ start: 4, end: 12 }, 6))).toBe(6);
  });

  it("Vorlauf: die Aufnahme endet trotzdem erst am Ende der Auswahl (Bezug bleibt der Einsatz)", () => {
    const punch = melodyPunch({ start: 4, end: 12 }, 2);
    expect(punchReached(punch, 9.9)).toBe(false);
    expect(punchReached(punch, 10)).toBe(true);
  });

  it("die Aufnahme endet selbst am Ende der Auswahl", () => {
    expect(punchReached({ from: 4, end: 12 }, 7.9)).toBe(false);
    expect(punchReached({ from: 4, end: 12 }, 8)).toBe(true);
    expect(punchReached({ from: 0, end: null }, 1000)).toBe(false);
  });
});

describe("Noten im Raster", () => {
  const g16 = grid("sixteenth", M44);

  it("Beginn und Ende auf den nächsten Rasterpunkt, absolut ab dem Einsatz", () => {
    const r = finishMelody([raw(0.07, 0.93), raw(1.02, 1.6, 64)], 4, g16, { from: 8, end: 12 });
    expect(r).toEqual({
      start: 8, end: 12,
      notes: [{ start: 8, beats: 1, pitch: 60, velocity: 90 }, { start: 9, beats: 0.5, pitch: 64, velocity: 90 }],
    });
  });

  it("Länge mindestens ein Rasterschritt", () => {
    const r = finishMelody([raw(1, 1.02)], 4, grid("eighth", M44), { from: 0, end: 4 });
    expect(r?.notes).toEqual([{ start: 1, beats: 0.5, pitch: 60, velocity: 90 }]);
  });

  it("Vorzähler: ganz darin gespielte Töne entfallen, ein früher Einsatz zählt ab 0", () => {
    const r = finishMelody([raw(-3, -2), raw(-0.1, 0.5, 62)], 2, g16, { from: 0, end: null });
    expect(r?.notes).toEqual([{ start: 0, beats: 0.5, pitch: 62, velocity: 90 }]);
  });

  it("ohne Auswahl ersetzt sie bis zum Rasterpunkt nach dem Stopp (Toleranz wie bei Akkorden)", () => {
    // Stopp bei 3,1 → 16tel-Raster: Rasterpunkt nach 3,1 − ⅛ = 3
    expect(finishMelody([], 3.1, g16, { from: 0, end: null })).toEqual({ start: 0, end: 3, notes: [] });
    expect(finishMelody([], 3.2, g16, { from: 0, end: null })?.end).toBe(3.25);
    // Stopp im Vorzähler: nichts zu ersetzen
    expect(finishMelody([], -1, g16, { from: 0, end: null })).toBeNull();
  });

  it("Vorlauf: Töne davor entfallen, ein gehaltener beginnt am Auswahlanfang", () => {
    // Einsatz (DAW-Start) bei 2, Auswahl 4–12; raw relativ zum Einsatz
    const punch = melodyPunch({ start: 4, end: 12 }, 2);
    const r = finishMelody([raw(0.5, 1, 60), raw(1.5, 3, 62), raw(3, 4, 64)], 8, g16, punch);
    expect(r).toEqual({
      start: 4, end: 12,
      notes: [
        { start: 4, beats: 1, pitch: 62, velocity: 90 },
        { start: 5, beats: 1, pitch: 64, velocity: 90 },
      ],
    });
    // nur Töne im Vorlauf: ersetzt wird trotzdem die Auswahl – Ergebnis leer, aber gültig
    expect(finishMelody([raw(0.5, 1, 60)], 8, g16, punch)).toEqual({ start: 4, end: 12, notes: [] });
    // verpasst: nichts
    expect(finishMelody([raw(0.5, 1, 60)], 1, g16, melodyPunch({ start: 4, end: 12 }, 12))).toBeNull();
  });

  it("Vorlauf: ein Legato-Ton, der knapp hinter dem Auswahlanfang endet, entfällt neben der ersten Note", () => {
    // Auswahl 4–12, DAW-Start 2: Vorlauf-Ton (höher) 3 → 4,04, erste echte Note 4,03 → 5
    const punch = melodyPunch({ start: 4, end: 12 }, 2);
    const r = finishMelody([raw(1, 2.04, 72), raw(2.03, 3, 60)], 8, g16, punch);
    expect(r?.notes).toEqual([{ start: 4, beats: 1, pitch: 60, velocity: 90 }]);
    // ein deutlich über den Auswahlanfang gehaltener Ton bleibt (beginnt dort)
    expect(finishMelody([raw(1, 2.6, 72)], 8, g16, punch)?.notes).toEqual([{ start: 4, beats: 0.5, pitch: 72, velocity: 90 }]);
  });

  it("Vorzähler ohne Clock: ein Legato-Ton, der knapp hinter dem Einsatz endet, entfällt neben der ersten Note", () => {
    const punch = melodyPunch({ start: 4, end: 12 });
    const r = finishMelody([raw(-1, 0.04, 72), raw(0.03, 1, 60)], 4, g16, punch);
    expect(r?.notes).toEqual([{ start: 4, beats: 1, pitch: 60, velocity: 90 }]);
    // knapp vor dem Einsatz angeschlagen (näher am Einsatz als am Rasterpunkt davor): zählt ab dem Einsatz, auch kurz
    expect(finishMelody([raw(-0.02, 0.1, 62)], 4, g16, punch)?.notes).toEqual([{ start: 4, beats: 0.25, pitch: 62, velocity: 90 }]);
  });

  it("Stopp, bevor das Ersetzen beginnt: nichts aufgenommen, mit und ohne Clock", () => {
    // DAW-Stopp im Vorlauf (Einsatz 2, Auswahl ab 4, Stopp bei 3)
    expect(finishMelody([], 1, g16, melodyPunch({ start: 4, end: 12 }, 2))).toBeNull();
    expect(finishMelody([raw(0.5, 0.9, 60)], 1.9, g16, melodyPunch({ start: 4, end: 12 }, 2))).toBeNull();
    // Stopp im Vorzähler mit Auswahl ohne Clock
    expect(finishMelody([], -2, g16, melodyPunch({ start: 4, end: 12 }))).toBeNull();
    // Stopp in der Auswahl: ersetzt weiter bis zum Auswahlende
    expect(finishMelody([], 3, g16, melodyPunch({ start: 4, end: 12 }, 2))).toEqual({ start: 4, end: 12, notes: [] });
    expect(finishMelody([], 1, g16, melodyPunch({ start: 4, end: 12 }))).toEqual({ start: 4, end: 12, notes: [] });
  });

  it("Vorlauf: das Raster bleibt am echten Takt, Töne in der Auswahl wie ohne Vorlauf", () => {
    // DAW-Start bei 1,5 (mitten im Takt), Auswahl ab 4: ein Ton auf Zählzeit 2 des zweiten Takts
    const punch = melodyPunch({ start: 4, end: 8 }, 1.5);
    expect(finishMelody([raw(3.52, 4.48, 67)], 6, grid("eighth", M44), punch)?.notes).toEqual([{ start: 5, beats: 1, pitch: 67, velocity: 90 }]);
  });

  it("mit Punch-Ende: Noten werden dort gekürzt, spätere entfallen", () => {
    const r = finishMelody([raw(3, 5), raw(4.1, 4.5)], 6, g16, { from: 0, end: 4 });
    expect(r).toEqual({ start: 0, end: 4, notes: [{ start: 3, beats: 1, pitch: 60, velocity: 90 }] });
  });

  it("Zählzeit-Raster in 6/8: punktierte Viertel", () => {
    const r = finishMelody([raw(1.3, 2.8, 67)], 3, grid("beat", M68), { from: 0, end: 3 });
    expect(r?.notes).toEqual([{ start: 1.5, beats: 1.5, pitch: 67, velocity: 90 }]);
  });

  it("Einsatz mitten im Takt: Raster am echten Takt (Auswahl ab 2,5, Ton auf Zählzeit 4)", () => {
    const r = finishMelody([raw(0.5, 1.5, 72)], 6, grid("beat", M44), melodyPunch({ start: 2.5, end: 8 }));
    expect(r?.notes).toEqual([{ start: 3, beats: 1, pitch: 72, velocity: 90 }]);
    // ein Ton genau am Einsatz bleibt am Einsatz (er ist selbst ein Rasterpunkt)
    expect(finishMelody([raw(0.02, 0.4, 72)], 6, grid("beat", M44), melodyPunch({ start: 2.5, end: 8 }))?.notes)
      .toEqual([{ start: 2.5, beats: 0.5, pitch: 72, velocity: 90 }]);
  });

  it("6/8 ab 1,0: Zählzeiten bleiben auf 0, 1,5, 3 des Takts", () => {
    const r = finishMelody([raw(1, 2.5, 72)], 5, grid("beat", M68), melodyPunch({ start: 1, end: 6 }));
    expect(r?.notes).toEqual([{ start: 1.5, beats: 1.5, pitch: 72, velocity: 90 }]);
  });

  it("Clock-Start auf ungerader 16tel: Achtel-Raster am Takt", () => {
    const r = finishMelody([raw(0.25, 0.75, 72)], 4, grid("eighth", M44), melodyPunch(null, 0.25));
    expect(r?.notes).toEqual([{ start: 0.5, beats: 0.5, pitch: 72, velocity: 90 }]);
  });

  it("7/8 (2+2+3), Einsatz auf der 2. Zählzeit: Ton auf dem nächsten Taktanfang bleibt dort", () => {
    const bars = barMap([item("a", 3.5, M78), item("b", 3.5)], M78);
    const r = finishMelody([raw(2.45, 3.4, 72)], 5, { choice: "beat", bars }, melodyPunch({ start: 1, end: 7 }));
    expect(r?.notes).toEqual([{ start: 3.5, beats: 1, pitch: 72, velocity: 90 }]);
  });

  it("4/4, Einsatz 1,5: Ton auf 2,0 bleibt auf 2,0", () => {
    const r = finishMelody([raw(0.48, 1.5, 72)], 4, grid("beat", M44), melodyPunch({ start: 1.5, end: 8 }));
    expect(r?.notes).toEqual([{ start: 2, beats: 1, pitch: 72, velocity: 90 }]);
  });

  it("ohne Punch-Ende: Ende am Rasterpunkt nach dem Stopp, auch hinter dem Ende der Folge im Takt der letzten Taktart", () => {
    // Folge 7/8 (ein Takt): Zählzeiten hinter dem Ende 3,5, 4,5, 5,5, 7
    const bars = barMap([item("a", 3.5, M78)], M78);
    expect(finishMelody([], 4.7, { choice: "beat", bars }, melodyPunch(null))?.end).toBe(5.5);
  });
});

describe("Begleitung der Melodie-Aufnahme mit Clock", () => {
  it("Ziel der Nachregelung: Einsatz + Beats seit dem DAW-Start (wie die Noten), endet am Ende der Begleitung", () => {
    expect(melodyClockTarget({ from: 6.25, end: 16 }, 0)).toEqual({ position: 6.25, ended: false });
    expect(melodyClockTarget({ from: 6.25, end: 16 }, 3.5)).toEqual({ position: 9.75, ended: false });
    expect(melodyClockTarget({ from: 6.25, end: 16 }, 9.75)).toEqual({ position: 16, ended: true });
  });
});

describe("Töne beim Warten auf den DAW-Start", () => {
  // Zeitbasis wie ClockFollower.elapsedAt: erster Tick bei 1000 ms, 120 BPM (500 ms je Beat), davor negativ.
  const beatOf = (ms: number) => (ms - 1000) / 500;

  it("Töne nach dem ersten Tick gehen mit ihrer Zeit in den Mitschnitt", () => {
    const w = new WaitingNotes();
    w.on(64, 100, 1000);
    w.off(64, 1250);
    w.on(67, 90, 1300);
    const take = new MelodyTake();
    w.replay(take, beatOf);
    expect(take.live()).toEqual([raw(0, 0.5, 64, 100), raw(0.6, null, 67, 90)]);
    expect(take.sounding).toBe(67);
  });

  it("vor dem ersten Tick beendete Töne entfallen, ein gehaltener zählt ab dem Einsatz (wie im Vorzähler)", () => {
    const w = new WaitingNotes();
    w.on(60, 80, 500);
    w.off(60, 700);
    w.on(62, 80, 980);
    w.off(62, 1200);
    const take = new MelodyTake();
    w.replay(take, beatOf);
    const r = finishMelody(take.notes(2), 2, grid("sixteenth", M44), { from: 0, end: null });
    expect(r?.notes).toEqual([{ start: 0, beats: 0.5, pitch: 62, velocity: 80 }]);
  });

  it("ohne Zeitbasis (null) nichts; nach dem Übernehmen leer", () => {
    const w = new WaitingNotes();
    w.on(60, 80, 1000);
    const take = new MelodyTake();
    w.replay(take, () => null);
    expect(take.live()).toEqual([]);
    w.on(62, 80, 1100);
    w.clear();
    w.replay(take, beatOf);
    expect(take.live()).toEqual([]);
  });

  it("nach Zeitstempel geordnet; begrenzt (die jüngsten bleiben)", () => {
    const w = new WaitingNotes();
    w.on(62, 80, 1200);
    w.on(60, 80, 1000);
    const take = new MelodyTake();
    w.replay(take, beatOf);
    expect(take.live()).toEqual([raw(0, 0.4, 60, 80), raw(0.4, null, 62, 80)]);
    const many = new WaitingNotes();
    for (let i = 0; i < MAX_WAITING + 10; i++) many.on(60 + (i % 2), 80, 1000 + i * 100);
    const t2 = new MelodyTake();
    many.replay(t2, beatOf);
    expect(t2.live()).toHaveLength(MAX_WAITING);
    expect(t2.live()[0].start).toBeCloseTo(beatOf(1000 + 10 * 100), 9);
  });
});
