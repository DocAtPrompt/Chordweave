import { Midi } from "@tonejs/midi";
import { describe, expect, it } from "vitest";
import { contentHash } from "../persistence/contentHash";
import { melodyEvents, type NoteEvent } from "../transport/events";
import { buildMidiFile } from "./midiFile";
import reference from "./midiFileReference.fixture.json";
import { referenceScenarios } from "./midiFileReference";

const TRACKS = { chord: "Akkorde", bass: "Bass", melody: "Melodie" };
const chords: NoteEvent[] = [
  { midi: 60, time: 0, duration: 3.98, velocity: 0.8, part: "chord" },
  { midi: 48, time: 0, duration: 1.98, velocity: 0.9, part: "bass" },
];
const melody = melodyEvents([
  { start: 0, beats: 1, pitch: 72, velocity: 100 },
  { start: 1, beats: 0.5, pitch: 74, velocity: 90 },
  { start: 1.5, beats: 4, pitch: 76, velocity: 127 },
]);

describe("MIDI-Export mit Melodie", () => {
  it("eigene Spur „Melodie“ auf dem Melodie-Kanal, Akkorde und Bass auf Kanal 1; Datei wieder eingelesen", () => {
    const bytes = buildMidiFile([...chords, ...melody], { bpm: 120, start: 0, end: 8, name: "x", trackNames: TRACKS, melodyChannel: 5 });
    const m = new Midi(bytes);
    expect(m.tracks.map((t) => t.name)).toEqual(["Akkorde", "Bass", "Melodie"]);
    expect(m.tracks.map((t) => t.channel)).toEqual([0, 0, 4]);
    const mel = m.tracks[2].notes;
    expect(mel.map((n) => n.midi)).toEqual([72, 74, 76]);
    expect(mel.map((n) => n.time)).toEqual([0, 0.5, 0.75]);
    // Note-Off vor dem nächsten Anschlag (NOTE_GAP), Anschlag 1–127 → 0–1
    expect(mel[0].duration).toBeCloseTo(0.49, 2);
    expect(mel[2].velocity).toBeCloseTo(1, 2);
    expect(mel[1].velocity).toBeCloseTo(90 / 127, 2);
  });

  it("Melodie bis zum Bereichsende gekürzt, Noten vor dem Bereich entfallen", () => {
    const m = new Midi(buildMidiFile([...chords, ...melody], { bpm: 120, start: 1, end: 3, name: "x", trackNames: TRACKS }));
    const mel = m.tracks.find((t) => t.name === "Melodie")!;
    expect(mel.channel).toBe(1); // Standard Kanal 2
    expect(mel.notes.map((n) => [n.midi, n.time])).toEqual([[74, 0], [76, 0.25]]);
    expect(mel.notes[1].duration).toBeCloseTo(0.75, 2);
  });

  it("ohne Melodie keine Melodie-Spur", () => {
    const m = new Midi(buildMidiFile(chords, { bpm: 120, start: 0, end: 8, name: "x", trackNames: TRACKS, melodyChannel: 3 }));
    expect(m.tracks.map((t) => t.name)).toEqual(["Akkorde", "Bass"]);
  });

  it("ohne Melodie byte-gleich wie vor der Melodie-Spur (Prüfsummen der Referenz)", () => {
    const hashes = referenceScenarios().map((sc) => contentHash(Array.from(buildMidiFile(sc.events, { ...sc.opts, trackNames: TRACKS, melodyChannel: 7 })).join(",")));
    expect(hashes).toEqual(reference);
  });
});
