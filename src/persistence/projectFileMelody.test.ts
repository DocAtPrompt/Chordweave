import { describe, expect, it } from "vitest";
import { makeChord } from "../theory";
import { presetCopy } from "../pattern/presets";
import { PROJECT_VERSION, parseProject, serializeProject, type ProjectData } from "./projectFile";

function sample(): ProjectData {
  const hold = { ...presetCopy("hold"), id: "p1" };
  return {
    version: PROJECT_VERSION,
    name: "Melodie",
    key: { tonic: "C", scale: "major" },
    sevenths: true,
    bpm: 96,
    meter: { num: 4, den: 4 },
    loop: { enabled: true, start: 0, end: 0 },
    voiceLeading: "jazzPop",
    autoRevoice: false,
    items: [
      { id: "a", chord: makeChord("C", "maj", { split: true }), beats: 4, melody: [{ at: 0, beats: 1, pitch: 60, velocity: 90 }, { at: 1.25, beats: 4, pitch: 64, velocity: 100 }] },
      { id: "b", chord: null, beats: 4, key: { tonic: "G", scale: "major" }, melody: [{ at: 2, beats: 0.25, pitch: 67, velocity: 1 }] },
      { id: "c", chord: makeChord("G", "7", { split: true }), beats: 2 },
    ],
    patterns: [hold],
    defaultPatternId: hold.id,
    soundId: "keys",
    melodySoundId: "lead",
    melodyVolume: 0.5,
    melodyMuted: false,
    chordsMuted: false,
    melodyAsTop: false,
    seed: 7,
  };
}
const raw = () => JSON.parse(serializeProject(sample()));
const parse = (o: unknown) => parseProject(JSON.stringify(o));
const detail = (r: ReturnType<typeof parseProject>) => (!r.ok && r.error.code === "invalid" ? r.error.detail : null);

describe("Projektdatei v5: N.C. und Melodie", () => {
  it("schreibt Version 5; Rundlauf mit N.C. und Melodie, danach textgleich", () => {
    expect(raw().version).toBe(5);
    const r = parseProject(serializeProject(sample()));
    expect(r).toEqual({ ok: true, data: sample() });
    if (r.ok) expect(serializeProject(r.data)).toBe(serializeProject(sample()));
  });
  it("N.C. ist eindeutig: chord null", () => {
    expect(raw().items[1].chord).toBeNull();
  });
  it("feste Feldreihenfolge: Element id, chord, beats, patternId?, key?, meter?, melody?; Note at, beats, pitch, velocity; sortiert", () => {
    const data = sample();
    const scrambled = {
      ...data,
      items: [{ melody: [{ velocity: 90, pitch: 64, beats: 1, at: 2 }, { pitch: 60, at: 0, velocity: 90, beats: 1 }], beats: 4, chord: null, id: "x" } as never],
    };
    const text = JSON.parse(serializeProject(scrambled));
    expect(Object.keys(text.items[0])).toEqual(["id", "chord", "beats", "melody"]);
    expect(Object.keys(text.items[0].melody[0])).toEqual(["at", "beats", "pitch", "velocity"]);
    expect(text.items[0].melody.map((x: { at: number }) => x.at)).toEqual([0, 2]);
  });
  it("Melodie-Einstellungen nur, wenn sie von der Vorgabe abweichen; fehlend → Vorgaben", () => {
    const def = raw();
    for (const k of ["melodySoundId", "melodyVolume", "melodyMuted", "chordsMuted", "melodyAsTop"]) expect(k in def).toBe(false);
    const data = { ...sample(), melodySoundId: "piano", melodyVolume: 0.25, melodyMuted: true, chordsMuted: true, melodyAsTop: true };
    const text = JSON.parse(serializeProject(data));
    expect(text).toMatchObject({ melodySoundId: "piano", melodyVolume: 0.25, melodyMuted: true, chordsMuted: true, melodyAsTop: true });
    expect(Object.keys(text).slice(-7)).toEqual(["soundId", "melodySoundId", "melodyVolume", "melodyMuted", "chordsMuted", "melodyAsTop", "seed"]);
    expect(parse(text)).toEqual({ ok: true, data });
  });
  it("ungültige Noten werden still korrigiert bzw. verworfen", () => {
    const o = raw();
    o.items[0].melody = [
      { at: 0.1, beats: 0.1, pitch: 60, velocity: 300 }, // aufs Raster, Mindestlänge, Anschlag begrenzt
      { at: 1, beats: 8, pitch: 62, velocity: 90 }, // überlappt → gekürzt
      { at: 3, beats: 1, pitch: 200, velocity: 90 }, // außerhalb 0–127
      { at: 2, beats: 1, pitch: 64, velocity: 90 },
      { at: 4, beats: 1, pitch: 65, velocity: 90 }, // beginnt nicht im Element
      "kaputt", { at: "1" }, null,
    ];
    const r = parse(o);
    expect(r.ok && r.data.items[0].melody).toEqual([
      { at: 0, beats: 0.25, pitch: 60, velocity: 127 },
      { at: 1, beats: 1, pitch: 62, velocity: 90 },
      { at: 2, beats: 1, pitch: 64, velocity: 90 },
    ]);
    o.items[0].melody = [{ at: 5, beats: 1, pitch: 60, velocity: 90 }];
    const empty = parse(o);
    expect(empty.ok && "melody" in empty.data.items[0]).toBe(false);
  });
  it("Prüffehler nur für kaputte Grundstruktur", () => {
    const o = raw();
    o.items[0].melody = "x";
    expect(detail(parse(o))).toEqual({ path: "items[0].melody", issue: { code: "notList" } });
    const p = raw();
    p.melodyMuted = "ja";
    expect(detail(parse(p))).toEqual({ path: "melodyMuted", issue: { code: "notBoolean" } });
    const q = raw();
    q.melodyVolume = 2;
    expect(detail(parse(q))).toEqual({ path: "melodyVolume", issue: { code: "notNumberBetween", min: 0, max: 1 } });
  });
  it("höchstens 4096 Noten im Projekt", () => {
    const o = raw();
    o.items = Array.from({ length: 2 }, (_, i) => ({
      id: `m${i}`, chord: null, beats: 64,
      melody: Array.from({ length: 2049 }, (_, k) => ({ at: (k % 256) * 0.25, beats: 0.25, pitch: 60, velocity: 90 })),
    }));
    // je Element nach dem Bereinigen 256 verschiedene Startzeiten – erst die Summe über die Grenze ist ein Fehler
    expect(parse(o).ok).toBe(true);
    o.items = Array.from({ length: 17 }, (_, i) => ({
      id: `m${i}`, chord: null, beats: 64,
      melody: Array.from({ length: 256 }, (_, k) => ({ at: k * 0.25, beats: 0.25, pitch: 60, velocity: 90 })),
    }));
    expect(detail(parse(o))).toEqual({ path: "items", issue: { code: "tooLong" } });
  });
  it("v1–v4 kennen weder N.C. noch Melodie", () => {
    const o = { ...raw(), version: 4 };
    expect(detail(parse(o))).toEqual({ path: "items[1].chord", issue: { code: "notObject" } });
    o.items = [o.items[0]];
    const r = parse(o);
    expect(r.ok && r.data.items[0].melody).toBeUndefined();
    expect(r.ok && r.data.version).toBe(5);
    expect(r.ok && [r.data.melodySoundId, r.data.melodyVolume, r.data.melodyMuted, r.data.chordsMuted, r.data.melodyAsTop]).toEqual(["lead", 0.5, false, false, false]);
  });
  it("neuere Versionen werden gemeldet (so lehnen ältere App-Stände v5 ab)", () => {
    expect(parse({ ...raw(), version: 6 })).toEqual({ ok: false, error: { code: "newerVersion" } });
  });
});
