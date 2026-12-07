import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord, type Chord } from "./chords";
import { chroma } from "./notes";
import { modulationRoutes, type RouteKind } from "./modulate";
import { normalizeKey, type Key } from "./scales";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const syms = (cs: Chord[]) => cs.map(chordSymbol).join(" ");
const route = (from: Chord | null, a: Key, b: Key, kind: RouteKind, sevenths = true) =>
  modulationRoutes(from, a, b, sevenths).find((r) => r.kind === kind);

describe("modulationRoutes", () => {
  it("C → G: Pivot, Dominante, ii–V, chromatisch, direkt", () => {
    const rs = modulationRoutes(makeChord("C", "maj7"), C, G, true);
    expect(rs.map((r) => r.kind)).toEqual(["pivot", "dominant", "iiV", "chromatic", "direct"]);
    expect(syms(route(null, C, G, "pivot")!.chords)).toBe("Em7 D7 Gmaj7");
    expect(route(null, C, G, "pivot")!.reason).toEqual({ kind: "pivot", pivot: makeChord("E", "m7"), inFrom: "iii7", fromKey: C, inTo: "vi7", toKey: G });
    expect(syms(route(null, C, G, "dominant")!.chords)).toBe("D7 Gmaj7");
    expect(syms(route(null, C, G, "iiV")!.chords)).toBe("Am7 D7 Gmaj7");
    expect(syms(route(null, C, G, "chromatic")!.chords)).toBe("A♭7 Gmaj7");
    expect(syms(route(null, C, G, "direct")!.chords)).toBe("Gmaj7");
  });

  it("nutzt ohne Septakkorde Dreiklänge, die Dominante bleibt V7", () => {
    expect(syms(route(null, C, G, "pivot", false)!.chords)).toBe("Em D7 G");
    expect(syms(route(null, C, G, "iiV", false)!.chords)).toBe("Am D7 G");
  });

  it("Moll-Ziele: halbvermindertes ii und Moll-Tonika", () => {
    expect(syms(route(null, C, { tonic: "A", scale: "minor" }, "iiV")!.chords)).toBe("Bm7♭5 E7 Am7");
    expect(syms(route(null, { tonic: "A", scale: "minor" }, C, "dominant")!.chords)).toBe("G7 Cmaj7");
  });

  it("Pivot nur mit gemeinsamem leitereigenem Akkord", () => {
    expect(route(null, C, { tonic: "F#", scale: "major" }, "pivot")).toBeUndefined();
    expect(route(null, C, { tonic: "Eb", scale: "major" }, "pivot")).toBeUndefined();
    // der Pivot ist nie das ii der Zieltonart (das wäre die ii–V-Route)
    expect(syms(route(null, C, G, "pivot")!.chords)).toBe("Em7 D7 Gmaj7");
    expect(syms(route(null, C, { tonic: "F", scale: "major" }, "pivot")!.chords)).toBe("Dm7 C7 Fmaj7");
  });

  it("chromatisch über den Leittonakkord, wenn der Bezug schon das Tritonus-Substitut ist", () => {
    expect(syms(route(makeChord("Ab", "7"), C, G, "chromatic")!.chords)).toBe("F♯°7 Gmaj7");
  });

  it("gleiche Tonart ergibt keine Routen; alle Paare enden auf der Zieltonika", () => {
    expect(modulationRoutes(null, C, C, true)).toEqual([]);
    const tonics = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    for (const a of tonics) for (const sa of ["major", "minor"]) for (const b of tonics) for (const sb of ["major", "minor"]) {
      const from = { tonic: a, scale: sa };
      const to = { tonic: b, scale: sb };
      for (const r of modulationRoutes(null, from, to, true)) {
        const last = r.chords[r.chords.length - 1];
        expect(chroma(last.root), `${a}${sa}→${b}${sb} ${r.kind}`).toBe(chroma(b));
        expect(r.beats).toHaveLength(r.chords.length);
      }
    }
  });

  it("chromatische Route ohne Doppelvorzeichen und ohne F♭/C♭", () => {
    const chrom = (tonic: string, scale = "major") => syms(route(null, C, { tonic, scale }, "chromatic")!.chords);
    expect(chrom("Gb")).toBe("G7 G♭maj7");
    expect(chrom("Db")).toBe("D7 D♭maj7");
    expect(chrom("Ab")).toBe("A7 A♭maj7");
    expect(chrom("Eb")).toBe("E7 E♭maj7");
    expect(chrom("Bb")).toBe("B7 B♭maj7");
    expect(chrom("Bb", "minor")).toBe("B7 B♭m7");
  });

  it("Modulation nach G♭, D♭ und A♭", () => {
    const Gb = { tonic: "Gb", scale: "major" };
    expect(syms(route(null, C, Gb, "dominant")!.chords)).toBe("D♭7 G♭maj7");
    expect(syms(route(null, C, Gb, "iiV")!.chords)).toBe("A♭m7 D♭7 G♭maj7");
    expect(route(null, C, Gb, "pivot")).toBeUndefined();
    const Db = { tonic: "Db", scale: "major" };
    expect(syms(route(null, C, Db, "iiV")!.chords)).toBe("E♭m7 A♭7 D♭maj7");
    const Ab = { tonic: "Ab", scale: "major" };
    expect(syms(route(null, { tonic: "Eb", scale: "major" }, Ab, "pivot")!.chords)).toBe("Fm7 E♭7 A♭maj7");
    expect(route(null, { tonic: "Eb", scale: "major" }, Ab, "pivot")!.reason).toMatchObject({ kind: "pivot", inFrom: "ii7", inTo: "vi7", toKey: Ab });
    for (const to of [Gb, Db, Ab]) for (const r of modulationRoutes(null, C, to, true)) {
      for (const c of r.chords) expect(c.root, `${to.tonic} ${r.kind}`).not.toMatch(/##|bb/);
    }
  });

  it("Leittonakkord ohne Doppelvorzeichen, alle Grundtöne als Ziel", () => {
    expect(syms(route(makeChord("A", "maj7"), { tonic: "A", scale: "major" }, { tonic: "G#", scale: "minor" }, "chromatic")!.chords)).toBe("G°7 G♯m7");
    const tonics = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
    for (const t of tonics) for (const scale of ["major", "minor"]) {
      const to = normalizeKey({ tonic: t, scale }); // wie project.setKey
      const sub = route(null, C, to, "chromatic")?.chords[0];
      if (!sub) continue; // C Dur → C Dur: keine Routen
      for (const from of [null, sub]) {
        for (const r of modulationRoutes(from, C, to, true)) {
          for (const c of r.chords) expect(c.root, `${t} ${scale} ${r.kind}`).not.toMatch(/##|bb/);
        }
      }
    }
  });

  it("keine zwei Routen mit gleichen Akkorden", () => {
    const tonics = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    for (const a of tonics) for (const sa of ["major", "minor"]) for (const b of tonics) for (const sb of ["major", "minor"]) {
      for (const sevenths of [true, false]) {
        const rs = modulationRoutes(null, { tonic: a, scale: sa }, { tonic: b, scale: sb }, sevenths);
        const seqs = rs.map((r) => syms(r.chords));
        expect(new Set(seqs).size, `${a}${sa}→${b}${sb} ${seqs.join(" | ")}`).toBe(seqs.length);
      }
    }
  });
});

