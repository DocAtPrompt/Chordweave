import { describe, expect, it } from "vitest";
import { makeChord, type Key } from "../theory";
import type { Meter } from "../meter";
import type { TimelineItem } from "../store/progression";
import { hasMelody, melodyLeadsheetLayout, type LeadNote, type MelodyPart } from "./melodyLayout";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const M44: Meter = { num: 4, den: 4 };
const M68: Meter = { num: 6, den: 8 };
const item = (id: string, beats: number, root: string | null = "C", extra: Partial<TimelineItem> = {}): TimelineItem => ({
  id, chord: root ? makeChord(root, "maj") : null, beats, ...extra,
});
const note = (start: number, beats: number, pitch: number): LeadNote => ({ start, beats, pitch });
/** Kurzform je Takt: Wert (+ „~“ bei Bogen), Pausen mit „r“. */
const short = (parts: MelodyPart[]) => parts.map((p) => `${p.duration}${p.tieOut ? "~" : ""}`).join(" ");

describe("melodyLeadsheetLayout – Notenwerte, Pausen, Bögen", () => {
  it("16tel–Achtel–16tel und 16tel–punktierte Achtel bleiben in der Zählzeit", () => {
    const l = melodyLeadsheetLayout([item("a", 4)], [
      note(0, 0.25, 72), note(0.25, 0.5, 74), note(0.75, 0.25, 76), note(1, 0.25, 77), note(1.25, 0.75, 79), note(2, 2, 72),
    ], M44, { key: C });
    expect(short(l.melody[0])).toBe("16 8 16 16 8d h");
  });

  it("Viertel, Achtel, 16tel und punktierte Achtel in 4/4; Rest des Takts als Pausen", () => {
    const l = melodyLeadsheetLayout([item("a", 4)], [
      note(0, 1, 72), note(1, 0.5, 74), note(1.5, 0.5, 76), note(2, 0.75, 77), note(2.75, 0.25, 79),
    ], M44, { key: C });
    expect(short(l.melody[0])).toBe("q 8 8 8d 16 qr");
  });

  it("Pausen am Anfang und in der Mitte; ganzer leerer Takt = ganze Pause", () => {
    const l = melodyLeadsheetLayout([item("a", 4), item("b", 4)], [note(1.5, 0.5, 72)], M44, { key: C });
    expect(short(l.melody[0])).toBe("qdr 8 hr");
    expect(short(l.melody[1])).toBe("wr");
  });

  it("kein offener Haltebogen am Schluss: eine über das Ende hinausklingende Note endet im letzten Takt", () => {
    const l = melodyLeadsheetLayout([item("a", 4)], [note(3, 2, 72)], M44, { key: C });
    expect(short(l.melody[0])).toBe("hdr q");
    // innerhalb des letzten Takts bleiben die Bögen (Note über die Taktmitte in den Rest hinter dem Folgenende)
    const tail = melodyLeadsheetLayout([item("a", 2.5)], [note(0.5, 6, 72)], M44, { key: C });
    expect(short(tail.melody[0])).toBe("8r 8~ q~ h");
    // über mehrere Takte: Bogen in den letzten Takt, dort ohne Bogen hinaus
    const two = melodyLeadsheetLayout([item("a", 4), item("b", 4)], [note(2, 9, 72)], M44, { key: C });
    expect(short(two.melody[0])).toBe("hr h~");
    expect(short(two.melody[1])).toBe("w");
  });

  it("ganz leerer Takt = Ganztaktpause in jeder Taktart (ohne Punkt), verkürzte leere Takte in Werten", () => {
    const meters: Meter[] = [
      { num: 2, den: 4 }, { num: 3, den: 4 }, M44, { num: 5, den: 4 }, { num: 6, den: 4 }, { num: 7, den: 4 },
      { num: 5, den: 8, groups: [3, 2] }, M68, { num: 7, den: 8, groups: [2, 2, 3] }, { num: 9, den: 8 }, { num: 12, den: 8 },
    ];
    for (const m of meters) {
      const len = (m.num * 4) / m.den;
      const l = melodyLeadsheetLayout([item("a", len), item("b", len, "G")], [note(0, 1, 72)], m, { key: C });
      expect(l.melody[1], `${m.num}/${m.den}`).toEqual([{
        kind: "rest", duration: "wr", startBeat: 0, beats: len, pitch: null, staff: null, tieOut: false, tiedIn: false,
        itemIndex: 1, measureRest: true,
      }]);
    }
    // verkürzter leerer Takt (2½ Viertel vor einem Taktartwechsel): Pausen in Werten
    const cut = melodyLeadsheetLayout([item("a", 4), item("b", 2.5), item("c", 3, "G", { meter: { num: 3, den: 4 } })], [note(0, 1, 72)], M44, { key: C });
    expect(short(cut.melody[1])).toBe("hr 8r");
    expect(cut.melody[1].some((p) => p.measureRest)).toBe(false);
  });

  it("leerer Takt mit Akkordwechsel in der Mitte: Pausen je Akkord (Symbol am Pausenwert), keine Ganztaktpause", () => {
    const l = melodyLeadsheetLayout([item("a", 4), item("b", 2, "F"), item("c", 2, "G")], [note(0, 1, 72)], M44, { key: C });
    expect(short(l.melody[1])).toBe("hr hr");
    expect(l.melody[1].map((p) => p.itemIndex)).toEqual([1, 2]);
  });

  it("Haltebögen über Zählzeit- und Taktgrenzen (Synkope, über den Taktstrich gehaltener Ton)", () => {
    const l = melodyLeadsheetLayout([item("a", 4), item("b", 4, "G")], [note(0.5, 1, 72), note(3, 2, 74)], M44, { key: C });
    expect(short(l.melody[0])).toBe("8r 8~ 8 8r qr q~");
    // Fortsetzung im nächsten Takt: übergebunden, ohne Vorzeichen; dort beginnt G (Symbol an der Fortsetzung)
    expect(l.melody[1][0]).toMatchObject({ kind: "note", duration: "q", tiedIn: true, itemIndex: 1 });
  });

  it("Akkordwechsel mitten in einer Note: Note wird übergebunden, das Symbol steht am neuen Notenwert", () => {
    const l = melodyLeadsheetLayout([item("a", 2), item("b", 2, "F")], [note(0, 4, 72)], M44, { key: C });
    expect(short(l.melody[0])).toBe("h~ h");
    expect(l.melody[0].map((p) => p.itemIndex)).toEqual([0, 1]);
  });

  it("N.C. trägt das Symbol, die Melodie läuft weiter (keine Pause erzwungen)", () => {
    const l = melodyLeadsheetLayout([item("a", 2), item("n", 2, null)], [note(0, 4, 72)], M44, { key: C });
    expect(l.melody[0][1]).toMatchObject({ kind: "note", itemIndex: 1 });
  });

  it("6/8: Werte nach Gruppen (punktierte Viertel je Gruppe, nicht über die Taktmitte), Viertel in der Gruppe", () => {
    const l = melodyLeadsheetLayout([item("a", 3)], [note(0, 1.5, 72), note(1.5, 1, 74), note(2.5, 0.5, 76)], M68, { key: C });
    expect(short(l.melody[0])).toBe("qd q 8");
    const across = melodyLeadsheetLayout([item("a", 3)], [note(1, 1, 72)], M68, { key: C });
    expect(short(across.melody[0])).toBe("qr 8~ 8 8r 8r".replace(" 8r 8r", " qr"));
  });

  it("7/8 (2+2+3): 16tel und Achtel bleiben in ihrer Gruppe", () => {
    const l = melodyLeadsheetLayout([item("a", 3.5)], [note(0, 0.25, 72), note(0.25, 0.75, 74), note(1, 2.5, 76)], { num: 7, den: 8, groups: [2, 2, 3] }, { key: C });
    expect(l.melody[0].reduce((s, p) => s + p.beats, 0)).toBe(3.5);
    // die zweite Note kreuzt die erste Gruppengrenze nicht ohne Bogen
    const second = l.melody[0].filter((p) => p.pitch === 74);
    expect(second.map((p) => p.duration)).toEqual(["8d"]);
    expect(l.melody[0].filter((p) => p.pitch === 76).map((p) => p.duration)).toEqual(["q", "qd"]);
  });

  it("Summe je Takt = Taktlänge, auch in verkürzten Takten und am Folgenende", () => {
    const items = [item("a", 2.5), item("b", 4, "G", { meter: { num: 3, den: 4 } })];
    const l = melodyLeadsheetLayout(items, [note(0, 0.25, 60), note(2, 3, 64), note(6, 2, 67)], M44, { key: C });
    const bars = l.lines.flatMap((x) => x.bars);
    bars.forEach((b) => expect(l.melody[b.index].reduce((s, p) => s + p.beats, 0)).toBeCloseTo(b.length));
  });
});

describe("melodyLeadsheetLayout – Schreibweise und Schlüssel", () => {
  it("Vorzeichen relativ zur Vorzeichnung, gelten bis zum Taktende, Auflösungszeichen", () => {
    const l = melodyLeadsheetLayout([item("a", 4, "G", { key: G })], [note(0, 1, 66), note(1, 1, 65), note(2, 1, 65), note(3, 1, 66)], M44, { key: C });
    // G-Dur: F♯ ohne Zeichen, F mit Auflösungszeichen (nur das erste), danach F♯ wieder mit Kreuz
    expect(l.melody[0].map((p) => [p.staff?.name, p.staff?.keyAccidental])).toEqual([["F#", null], ["F", "n"], ["F", null], ["F#", "#"]]);
  });

  it("chromatischer Ton nach dem klingenden Akkord geschrieben (G♯ über E7 in A-Moll)", () => {
    const items = [{ id: "a", chord: makeChord("E", "7"), beats: 4 }];
    const l = melodyLeadsheetLayout(items, [note(0, 4, 68)], M44, { key: { tonic: "A", scale: "minor" } });
    expect(l.melody[0][0].staff).toMatchObject({ name: "G#", keyAccidental: "#" });
  });

  it("übergebundene Fortsetzung trägt kein Vorzeichen", () => {
    const l = melodyLeadsheetLayout([item("a", 4), item("b", 4)], [note(3, 2, 61)], M44, { key: C });
    // leiterfremd ohne Folgenote: Tonart-Regel (♯1 in C-Dur)
    expect(l.melody[0].at(-1)!.staff).toMatchObject({ name: "C#", keyAccidental: "#" });
    expect(l.melody[1][0].staff).toMatchObject({ name: "C#", keyAccidental: null });
  });

  it("leiterfremde Nicht-Akkordtöne nach der Fortschreitung (F♯ → G, B♭ → A, C♯ → D, G♯ → A über C)", () => {
    const names = (pitches: number[]) =>
      melodyLeadsheetLayout([item("a", 4)], pitches.map((p, i) => note(i, 1, p)), M44, { key: C }).melody[0].map((p) => p.staff?.name);
    expect(names([66, 67, 70, 69])).toEqual(["F#", "G", "Bb", "A"]);
    expect(names([61, 62, 68, 69])).toEqual(["C#", "D", "G#", "A"]);
    expect(names([67, 66, 65, 64])).toEqual(["G", "Gb", "F", "E"]);
    // F-Dur: F♯ aufwärts zu G
    const f = melodyLeadsheetLayout([item("a", 4, "F")], [note(0, 1, 66), note(1, 1, 67)], M44, { key: { tonic: "F", scale: "major" } });
    expect(f.melody[0].map((p) => p.staff?.name)).toEqual(["F#", "G", undefined]);
  });

  it("Vorzeichen bis zum Taktende mit Auflösungszeichen (C-Dur und E♭-Dur)", () => {
    const l = melodyLeadsheetLayout([item("a", 4)], [note(0, 1, 66), note(1, 1, 67), note(2, 1, 65), note(3, 1, 66)], M44, { key: C });
    // F♯ (♯), G, F (♮), F♯ am Taktende: Tonart-Regel ♯4, wieder mit Kreuz
    expect(l.melody[0].map((p) => [p.staff?.name, p.staff?.keyAccidental])).toEqual([["F#", "#"], ["G", null], ["F", "n"], ["F#", "#"]]);
    const Eb: Key = { tonic: "Eb", scale: "major" };
    const e = melodyLeadsheetLayout([item("a", 4, "Eb")], [note(0, 1, 64), note(1, 1, 65), note(2, 1, 63), note(3, 1, 64)], M44, { key: Eb });
    // E♮ aufwärts zu F (♮), F, E♭ (♭ wieder), E♮ ohne Folgenote: ♯1 = E (♮)
    expect(e.melody[0].map((p) => [p.staff?.name, p.staff?.keyAccidental])).toEqual([["E", "n"], ["F", null], ["Eb", "b"], ["E", "n"]]);
  });

  it("über den Akkordwechsel gehaltener Ton behält seine Schreibweise (G♯ über E7, gebunden nach Am)", () => {
    const items = [{ id: "a", chord: makeChord("E", "7"), beats: 4 }, { id: "b", chord: makeChord("A", "m"), beats: 4 }];
    const l = melodyLeadsheetLayout(items, [note(2, 4, 68), note(6, 2, 69)], M44, { key: C });
    expect(l.melody[0].at(-1)!.staff).toMatchObject({ name: "G#", keyAccidental: "#" });
    expect(l.melody[1][0].staff).toMatchObject({ name: "G#", keyAccidental: null });
  });

  it("überwiegend tiefe Melodie: Violinschlüssel mit unterlegter 8, Noten eine Oktave höher notiert", () => {
    const low = melodyLeadsheetLayout([item("a", 4)], [note(0, 2, 48), note(2, 2, 52)], M44, { key: C });
    expect(low.clef).toBe("treble8vb");
    expect(low.melody[0][0].staff).toMatchObject({ name: "C", octave: 4 });
    const high = melodyLeadsheetLayout([item("a", 4)], [note(0, 4, 72)], M44, { key: C });
    expect(high.clef).toBe("treble");
    expect(high.melody[0][0].staff).toMatchObject({ octave: 5 });
  });

  it("hasMelody", () => {
    expect(hasMelody([item("a", 4)])).toBe(false);
    expect(hasMelody([item("a", 4, "C", { melody: [{ at: 0, beats: 1, pitch: 60, velocity: 100 }] })])).toBe(true);
  });
});
