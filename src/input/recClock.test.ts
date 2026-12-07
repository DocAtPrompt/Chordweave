import { describe, expect, it } from "vitest";
import { BarClock, RecClock, audibleAtMs, contextLatency, metronomeClicks, positionOfBeat } from "./recClock";
import type { Meter } from "../meter";
import { barMap, type TimelineItem } from "../store/progression";
import { makeChord } from "../theory";

const M44: Meter = { num: 4, den: 4 };
const M34: Meter = { num: 3, den: 4 };

describe("RecClock", () => {
  // 120 BPM: 500 ms je Schlag; Vorzähler 4 Schläge ab 1000 ms → Beat 0 bei 3000 ms
  const c = new RecClock(1000, 120, M44);

  it("rechnet Millisekunden in Beats ab Aufnahmebeginn", () => {
    expect(c.startMs).toBe(3000);
    expect(c.beatAt(3000)).toBe(0);
    expect(c.beatAt(2500)).toBe(-1);
    expect(c.beatAt(4250)).toBe(2.5);
  });

  it("zeigt Vorzähler und Takt · Schlag", () => {
    expect(c.position(900)).toEqual({ countIn: true, bar: 1, beat: 1 });
    expect(c.position(2600)).toEqual({ countIn: true, bar: 1, beat: 4 });
    expect(c.position(3000)).toEqual({ countIn: false, bar: 1, beat: 1 });
    expect(c.position(3000 + 5 * 500 + 10)).toEqual({ countIn: false, bar: 2, beat: 2 });
  });

  it("betont Schlag 1 jedes Takts", () => {
    expect([0, 1, 2, 3, 4, 5].map((k) => c.click(k).kind)).toEqual(["bar", "pulse", "pulse", "pulse", "bar", "pulse"]);
    expect(new RecClock(0, 90, M34).click(3)).toEqual({ beat: 3, kind: "bar" });
  });
});

describe("positionOfBeat", () => {
  it("zeigt Takt · Schlag ab Aufnahmebeginn, ohne Vorzähler davor Takt 1 · 1", () => {
    expect(positionOfBeat(5.5, M44, 0)).toEqual({ countIn: false, bar: 2, beat: 2 });
    expect(positionOfBeat(-0.5, M44, 0)).toEqual({ countIn: false, bar: 1, beat: 1 });
    expect(positionOfBeat(-1, M34, 3)).toEqual({ countIn: true, bar: 1, beat: 3 });
  });
});

describe("Metronom und Vorzähler je Taktart", () => {
  const kinds = (m: Meter, bars = 1) => metronomeClicks(m, bars).map((c) => `${c.beat}:${c.kind}`);
  it("x/4: Klick je Viertel, Eins betont", () => {
    expect(kinds(M34, 2)).toEqual(["0:bar", "1:pulse", "2:pulse", "3:bar", "4:pulse", "5:pulse"]);
    expect(kinds({ num: 5, den: 4 })).toEqual(["0:bar", "1:pulse", "2:pulse", "3:pulse", "4:pulse"]);
  });
  it("x/8: Zählzeiten (Gruppenanfänge) und leise Achtel dazwischen", () => {
    expect(kinds({ num: 6, den: 8 })).toEqual(["0:bar", "0.5:sub", "1:sub", "1.5:pulse", "2:sub", "2.5:sub"]);
    expect(kinds({ num: 7, den: 8 })).toEqual(["0:bar", "0.5:sub", "1:pulse", "1.5:sub", "2:pulse", "2.5:sub", "3:sub"]);
    expect(kinds({ num: 7, den: 8, groups: [3, 2, 2] }, 2).slice(5, 9)).toEqual(["2.5:pulse", "3:sub", "3.5:bar", "4:sub"]);
    expect(kinds({ num: 5, den: 8, groups: [2, 3] })).toEqual(["0:bar", "0.5:sub", "1:pulse", "1.5:sub", "2:sub"]);
  });
  it("Vorzähler ein Takt der Taktart: Beat 0 nach einem 7/8-Takt (3½ Viertel)", () => {
    const c = new RecClock(1000, 120, { num: 7, den: 8 });
    expect(c.startMs).toBe(1000 + 3.5 * 500);
    expect(c.click(7)).toEqual({ beat: 3.5, kind: "bar" });
    expect(c.click(9)).toEqual({ beat: 4.5, kind: "pulse" });
    expect(c.position(1000 + 1.6 * 500)).toEqual({ countIn: true, bar: 1, beat: 2 });
    expect(c.position(c.startMs + 2.2 * 500)).toEqual({ countIn: false, bar: 1, beat: 3 });
    expect(c.position(c.startMs + 3.5 * 500)).toEqual({ countIn: false, bar: 2, beat: 1 });
  });
  it("Position ohne Ganzzahl-Annahmen: 6/8 zählt punktierte Viertel", () => {
    const m: Meter = { num: 6, den: 8 };
    expect([0, 1.4, 1.5, 2.9, 3, 4.6].map((b) => positionOfBeat(b, m, 0)).map((p) => `${p.bar}·${p.beat}`)).toEqual([
      "1·1", "1·1", "1·2", "1·2", "2·1", "2·2",
    ]);
    expect(positionOfBeat(-1, m, 3)).toEqual({ countIn: true, bar: 1, beat: 2 });
  });
});

describe("audibleAtMs", () => {
  it("rechnet Audiozeit in performance.now() um und addiert die Ausgangslatenz", () => {
    // Klick bei Audiozeit 10,15 s, jetzt 10,0 s = 5000 ms, Latenz 20 ms → hörbar bei 5170 ms
    expect(audibleAtMs(10.15, 10, 5000, 0.02)).toBeCloseTo(5170, 6);
    expect(audibleAtMs(10.15, 10, 5000, 0)).toBeCloseTo(5150, 6);
  });
  it("ungültige oder negative Latenz zählt als 0", () => {
    expect(audibleAtMs(1, 1, 100, Number.NaN)).toBe(100);
    expect(audibleAtMs(1, 1, 100, -1)).toBe(100);
    expect(audibleAtMs(1, 1, 100, undefined)).toBe(100);
  });
});

describe("contextLatency", () => {
  it("liest die Ausgangslatenz des nativen AudioContext hinter dem Wrapper (Tone 15)", () => {
    expect(contextLatency({ _nativeAudioContext: { outputLatency: 0.04, baseLatency: 0.01 }, baseLatency: 0.01 })).toBe(0.04);
  });

  it("fällt zurück auf outputLatency des Kontexts, dann baseLatency, dann 0", () => {
    expect(contextLatency({ outputLatency: 0.03, baseLatency: 0.01 })).toBe(0.03);
    expect(contextLatency({ _nativeAudioContext: { outputLatency: 0 }, baseLatency: 0.01 })).toBe(0.01);
    expect(contextLatency({ _nativeAudioContext: { baseLatency: 0.005 } })).toBe(0.005);
    expect(contextLatency({})).toBe(0);
    expect(contextLatency(null)).toBe(0);
    expect(contextLatency({ outputLatency: Number.NaN })).toBe(0);
  });
});

describe("Vorzähler und Metronom der Melodie-Aufnahme am echten Takt", () => {
  const item = (id: string, beats: number, meter?: Meter): TimelineItem => ({ id, chord: makeChord("C", "maj"), beats, ...(meter ? { meter } : {}) });
  const M78: Meter = { num: 7, den: 8, groups: [2, 2, 3] };
  const bars44 = barMap([item("a", 4)], M44);
  /** Klicks absolut (Beat der Folge) mit Art. */
  const clicks = (c: BarClock, n: number) => Array.from({ length: n }, (_, k) => c.click(k)).map((x) => `${x.beat + c.entry - c.countInBeats}:${x.kind}`);

  it("Einsatz am Anfang: ein Takt Vorzähler, Eins betont", () => {
    const c = new BarClock(1000, 120, bars44, 0);
    expect(c.countInBeats).toBe(4);
    expect(c.startMs).toBe(3000);
    expect(c.beatAt(3000)).toBe(0);
    expect(clicks(c, 6)).toEqual(["-4:bar", "-3:pulse", "-2:pulse", "-1:pulse", "0:bar", "1:pulse"]);
    expect(c.position(2600)).toEqual({ countIn: true, bar: 1, beat: 4 });
    expect(c.position(3000)).toEqual({ countIn: false, bar: 1, beat: 1 });
  });

  it("Einsatz auf Zählzeit 3 in 4/4: der Klick auf dem Einsatz ist die 3, die nächste Eins betont", () => {
    const c = new BarClock(0, 120, bars44, 2);
    expect(c.click(0).beat).toBe(0);
    expect(clicks(c, 7)).toEqual(["-2:pulse", "-1:pulse", "0:bar", "1:pulse", "2:pulse", "3:pulse", "4:bar"]);
    expect(c.position(c.startMs)).toEqual({ countIn: false, bar: 1, beat: 3 });
    expect(c.position(c.startMs - 500)).toEqual({ countIn: true, bar: 1, beat: 2 });
    expect(c.position(c.startMs + 2 * 500)).toEqual({ countIn: false, bar: 2, beat: 1 });
  });

  it("Einsatz 1,5 in 4/4: Klicks auf den Zählzeiten des Takts, der Vorzähler endet am Einsatz", () => {
    const c = new BarClock(0, 120, bars44, 1.5);
    expect(c.startMs).toBe(2000);
    // der erste Klick liegt ½ Beat nach dem Beginn des Vorzählers
    expect(c.click(0).beat).toBe(0.5);
    expect(clicks(c, 7)).toEqual(["-2:pulse", "-1:pulse", "0:bar", "1:pulse", "2:pulse", "3:pulse", "4:bar"]);
  });

  it("7/8 (2+2+3), Einsatz auf der 2. Zählzeit: Achtel, Zählzeiten normal, Eins am Taktanfang betont", () => {
    const c = new BarClock(0, 120, barMap([item("a", 3.5, M78)], M78), 1);
    expect(c.countInBeats).toBe(3.5);
    expect(clicks(c, 13)).toEqual([
      "-2.5:pulse", "-2:sub", "-1.5:pulse", "-1:sub", "-0.5:sub",
      "0:bar", "0.5:sub", "1:pulse", "1.5:sub", "2:pulse", "2.5:sub", "3:sub", "3.5:bar",
    ]);
  });

  it("Taktartwechsel und verkürzte Takte nach dem Einsatz: Klicks folgen der Abbildung", () => {
    // 4/4 C(4) F(2,5) | 7/8 G(3,5)
    const bars = barMap([item("a", 4), item("b", 2.5), item("c", 3.5, M78)], M44);
    const c = new BarClock(0, 120, bars, 4);
    expect(clicks(c, 13).slice(4)).toEqual(["4:bar", "5:pulse", "6:pulse", "6.5:bar", "7:sub", "7.5:pulse", "8:sub", "8.5:pulse", "9:sub"]);
    expect(c.position(c.startMs + 2.6 * 500)).toEqual({ countIn: false, bar: 3, beat: 1 });
  });
});
