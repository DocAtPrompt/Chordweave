import { Midi } from "@tonejs/midi";
import { describe, expect, it } from "vitest";
import { SCALES } from "../theory";
import type { NoteEvent } from "../transport/events";
import { buildMidiFile, midiKeySignature, midiMetronome } from "./midiFile";

const events: NoteEvent[] = [
  { midi: 60, time: 0, duration: 3.98, velocity: 0.8, part: "chord" },
  { midi: 64, time: 0, duration: 3.98, velocity: 0.8, part: "chord" },
  { midi: 48, time: 0, duration: 1.98, velocity: 0.9, part: "bass" },
  { midi: 65, time: 4, duration: 3.98, velocity: 0.8 },
];

const TRACKS = { chord: "Akkorde", bass: "Bass" };

describe("buildMidiFile", () => {
  it("schreibt Tempo, Taktart und Spuren", () => {
    const m = new Midi(buildMidiFile(events, { bpm: 120, start: 0, end: 8, name: "Test", trackNames: TRACKS }));
    expect(Math.round(m.header.tempos[0].bpm)).toBe(120);
    expect(m.header.timeSignatures[0].timeSignature).toEqual([4, 4]);
    expect(m.tracks.map((t) => t.name)).toEqual(["Akkorde", "Bass"]);
    expect(m.tracks[0].notes.map((n) => n.midi)).toEqual([60, 64, 65]);
    expect(m.tracks[1].notes.map((n) => n.midi)).toEqual([48]);
    expect(m.tracks[0].notes[2].time).toBeCloseTo(2);
    expect(m.tracks[0].notes[0].duration).toBeCloseTo(1.99, 2);
  });
  it("übernimmt die Spurnamen des Aufrufers", () => {
    const m = new Midi(buildMidiFile(events, { bpm: 120, start: 0, end: 8, name: "x", trackNames: { chord: "Chords", bass: "Bass" } }));
    expect(m.tracks.map((t) => t.name)).toEqual(["Chords", "Bass"]);
  });
  it("lässt die Bass-Spur ohne Bassnoten weg", () => {
    const m = new Midi(buildMidiFile(events.filter((e) => e.part !== "bass"), { bpm: 90, start: 0, end: 8, name: "x", trackNames: TRACKS }));
    expect(m.tracks.map((t) => t.name)).toEqual(["Akkorde"]);
  });
  it("exportiert nur den Bereich und verschiebt nach 0", () => {
    const m = new Midi(buildMidiFile(events, { bpm: 120, start: 4, end: 6, name: "x", trackNames: TRACKS }));
    expect(m.tracks[0].notes.map((n) => [n.midi, n.time])).toEqual([[65, 0]]);
    expect(m.tracks[0].notes[0].duration).toBeCloseTo(1);
  });
});

describe("Tonart-Ereignisse (Key Signature)", () => {
  const opts = { bpm: 120, start: 0, end: 16, name: "x", trackNames: TRACKS };
  /** Rohdaten der Key-Signature-Ereignisse (FF 59 02 sf mi) mit absoluter Zeit in Ticks. */
  function rawKeySignatures(bytes: Uint8Array): { ticks: number; sf: number; mi: number }[] {
    const out: { ticks: number; sf: number; mi: number }[] = [];
    let p = 14; // nach MThd
    const varint = () => { let v = 0; let b: number; do { b = bytes[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    p += 8; // MTrk + Länge (erste Spur = Kopfspur)
    let ticks = 0;
    for (;;) {
      ticks += varint();
      if (bytes[p++] !== 0xff) throw new Error("nur Meta-Ereignisse in der Kopfspur erwartet");
      const type = bytes[p++];
      const len = varint();
      if (type === 0x59) out.push({ ticks, sf: (bytes[p] << 24) >> 24, mi: bytes[p + 1] });
      p += len;
      if (type === 0x2f) return out;
    }
  }

  it("ohne Tonartangabe keine Ereignisse", () => {
    expect(rawKeySignatures(buildMidiFile(events, opts))).toEqual([]);
  });

  it("am Anfang und an jedem Wechsel (Startzeit des Wechselakkords), Datei wieder einlesbar", () => {
    const bytes = buildMidiFile(events, {
      ...opts,
      keys: [
        { time: 0, key: { tonic: "C", scale: "major" } },
        { time: 4, key: { tonic: "G", scale: "major" } },
        { time: 8, key: { tonic: "Eb", scale: "minor" } },
        { time: 10, key: { tonic: "F#", scale: "major" } },
      ],
    });
    const ppq = new Midi(bytes).header.ppq;
    expect(rawKeySignatures(bytes)).toEqual([
      { ticks: 0, sf: 0, mi: 0 }, { ticks: 4 * ppq, sf: 1, mi: 0 }, { ticks: 8 * ppq, sf: -6, mi: 1 }, { ticks: 10 * ppq, sf: 6, mi: 0 },
    ]);
    // @tonejs/midi liest die Ereignisse zurück (Tonart als Name der Dur-Vorzeichnung)
    const m = new Midi(bytes);
    expect(m.header.keySignatures.map((k) => [k.ticks, k.key, k.scale])).toEqual([
      [0, "C", "major"], [4 * ppq, "G", "major"], [8 * ppq, "Gb", "minor"], [10 * ppq, "F#", "major"],
    ]);
    // Noten und Spuren unverändert
    expect(m.tracks[0].notes.map((n) => n.midi)).toEqual([60, 64, 65]);
  });

  it("Bereich: Wechsel außerhalb [0, Länge) entfallen", () => {
    const bytes = buildMidiFile(events, {
      ...opts, start: 4, end: 6,
      keys: [{ time: 0, key: { tonic: "A", scale: "minor" } }, { time: 3, key: { tonic: "D", scale: "major" } }],
    });
    expect(rawKeySignatures(bytes)).toEqual([{ ticks: 0, sf: 0, mi: 1 }]);
  });
});

describe("midiKeySignature", () => {
  it("Dur und Moll", () => {
    expect(midiKeySignature({ tonic: "C", scale: "major" })).toEqual({ sf: 0, minor: false });
    expect(midiKeySignature({ tonic: "Bb", scale: "major" })).toEqual({ sf: -2, minor: false });
    expect(midiKeySignature({ tonic: "C#", scale: "minor" })).toEqual({ sf: 4, minor: true });
  });
  it("Kirchentonarten: Vorzeichen der Tonleiter, Kennung nach großer/kleiner Terz", () => {
    expect(midiKeySignature({ tonic: "D", scale: "dorian" })).toEqual({ sf: 0, minor: true });
    expect(midiKeySignature({ tonic: "G", scale: "mixolydian" })).toEqual({ sf: 0, minor: false });
    expect(midiKeySignature({ tonic: "E", scale: "phrygian" })).toEqual({ sf: 0, minor: true });
    expect(midiKeySignature({ tonic: "F", scale: "lydian" })).toEqual({ sf: 0, minor: false });
    expect(midiKeySignature({ tonic: "A", scale: "dorian" })).toEqual({ sf: 1, minor: true });
  });
  it("andere Skalen: Vorzeichnung von Dur bzw. Moll auf der Tonika", () => {
    expect(midiKeySignature({ tonic: "A", scale: "harmonicMinor" })).toEqual({ sf: 0, minor: true });
    expect(midiKeySignature({ tonic: "D", scale: "melodicMinor" })).toEqual({ sf: -1, minor: true });
    expect(midiKeySignature({ tonic: "G", scale: "lydianDominant" })).toEqual({ sf: 1, minor: false });
  });
  it("mehr als sieben Vorzeichen: enharmonisch nächstliegende Vorzeichnung", () => {
    expect(midiKeySignature({ tonic: "G#", scale: "major" })).toEqual({ sf: -4, minor: false }); // A♭
    expect(midiKeySignature({ tonic: "A#", scale: "dorian" })).toEqual({ sf: -4, minor: true }); // G♯-Dur → A♭
    expect(midiKeySignature({ tonic: "Fb", scale: "major" })).toEqual({ sf: 4, minor: false }); // E
  });
  it("alle Tonarten der Palette: sf zwischen −7 und 7", () => {
    for (const tonic of ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B", "Cb"]) {
      for (const { id: scale } of SCALES) {
        const { sf } = midiKeySignature({ tonic, scale });
        expect(Math.abs(sf)).toBeLessThanOrEqual(7);
      }
    }
  });
});

describe("Taktart-Ereignisse (Time Signature)", () => {
  const opts = { bpm: 120, start: 0, end: 16, name: "x", trackNames: TRACKS };
  /** Rohdaten der Kopfspur: Time Signature (FF 58 04 nn dd cc bb) und Key Signature (FF 59 02 sf mi) mit Ticks. */
  function rawHeader(bytes: Uint8Array) {
    const times: { ticks: number; nn: number; dd: number; cc: number; bb: number }[] = [];
    const keys: { ticks: number; sf: number }[] = [];
    let p = 14 + 8;
    const varint = () => { let v = 0; let b: number; do { b = bytes[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    let ticks = 0;
    for (;;) {
      ticks += varint();
      if (bytes[p++] !== 0xff) throw new Error("nur Meta-Ereignisse in der Kopfspur erwartet");
      const type = bytes[p++];
      const len = varint();
      if (type === 0x58) times.push({ ticks, nn: bytes[p], dd: bytes[p + 1], cc: bytes[p + 2], bb: bytes[p + 3] });
      if (type === 0x59) keys.push({ ticks, sf: (bytes[p] << 24) >> 24 });
      p += len;
      if (type === 0x2f) return { times, keys };
    }
  }

  it("ohne Angabe 4/4 am Anfang", () => {
    expect(rawHeader(buildMidiFile(events, opts)).times).toEqual([{ ticks: 0, nn: 4, dd: 2, cc: 24, bb: 8 }]);
  });

  it("am Anfang, an Wechseln und verkürzten Takten; Nenner 8 als 2³; Metronom je Zählzeit; wieder einlesbar", () => {
    const bytes = buildMidiFile(events, {
      ...opts,
      timeSigs: [
        { time: 0, sig: { num: 4, den: 4 } }, { time: 4, sig: { num: 2, den: 4 } }, { time: 6, sig: { num: 7, den: 8 } },
        { time: 13, sig: { num: 5, den: 8 } }, { time: 15.5, sig: { num: 6, den: 8 } },
      ],
    });
    const ppq = new Midi(bytes).header.ppq;
    expect(rawHeader(bytes).times).toEqual([
      { ticks: 0, nn: 4, dd: 2, cc: 24, bb: 8 }, { ticks: 4 * ppq, nn: 2, dd: 2, cc: 24, bb: 8 },
      { ticks: 6 * ppq, nn: 7, dd: 3, cc: 12, bb: 8 }, { ticks: 13 * ppq, nn: 5, dd: 3, cc: 12, bb: 8 },
      { ticks: 15.5 * ppq, nn: 6, dd: 3, cc: 36, bb: 8 },
    ]);
    const m = new Midi(bytes);
    expect(m.header.timeSignatures.map((t) => [t.ticks, t.timeSignature])).toEqual([
      [0, [4, 4]], [4 * ppq, [2, 4]], [6 * ppq, [7, 8]], [13 * ppq, [5, 8]], [15.5 * ppq, [6, 8]],
    ]);
    expect(m.tracks[0].notes.map((n) => n.midi)).toEqual([60, 64, 65]);
  });

  it("zusammen mit Tonart-Ereignissen: beide korrekt (Korrektur der Vorzeichen trifft nur Key Signatures)", () => {
    const bytes = buildMidiFile(events, {
      ...opts,
      keys: [{ time: 0, key: { tonic: "Eb", scale: "major" } }, { time: 4, key: { tonic: "E", scale: "major" } }],
      timeSigs: [{ time: 0, sig: { num: 3, den: 4 } }, { time: 4, sig: { num: 12, den: 8 } }],
    });
    const ppq = new Midi(bytes).header.ppq;
    const raw = rawHeader(bytes);
    expect(raw.keys).toEqual([{ ticks: 0, sf: -3 }, { ticks: 4 * ppq, sf: 4 }]);
    expect(raw.times).toEqual([{ ticks: 0, nn: 3, dd: 2, cc: 24, bb: 8 }, { ticks: 4 * ppq, nn: 12, dd: 3, cc: 36, bb: 8 }]);
  });

  it("Bereich: Angaben ab der Bereichslänge entfallen", () => {
    const bytes = buildMidiFile(events, { ...opts, start: 4, end: 8, timeSigs: [{ time: 0, sig: { num: 6, den: 8 } }, { time: 4, sig: { num: 3, den: 4 } }] });
    expect(rawHeader(bytes).times).toEqual([{ ticks: 0, nn: 6, dd: 3, cc: 36, bb: 8 }]);
  });

  it("midiMetronome: Viertel 24, punktierte Viertel 36 (6/8, 9/8, 12/8, 3/8), sonst Achtel 12", () => {
    expect(midiMetronome({ num: 3, den: 4 })).toBe(24);
    expect(midiMetronome({ num: 9, den: 8 })).toBe(36);
    expect(midiMetronome({ num: 3, den: 8 })).toBe(36);
    expect(midiMetronome({ num: 7, den: 8, groups: [3, 2, 2] })).toBe(12);
    expect(midiMetronome({ num: 5, den: 8 })).toBe(12);
  });
});
