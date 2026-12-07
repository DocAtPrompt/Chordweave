import { describe, expect, it } from "vitest";
import { analyze, pivotAnalysis } from "./analysis";
import { makeChord } from "./chords";
import { Interval } from "tonal";
import { chroma, transpose } from "./notes";
import { diatonicChords } from "./diatonic";
import { buildPalette } from "./palette";
import { SCALES, keysEqual, normalizeKey, scaleNotes, type Key } from "./scales";
import { effectiveSemis, transposeChord, transposeKey } from "./transpose";
import { voiceChord } from "./voicing";

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const D: Key = { tonic: "D", scale: "major" };

describe("keysEqual", () => {
  it("vergleicht Schreibweise nach normalizeKey und Skala", () => {
    expect(keysEqual(C, { tonic: "C", scale: "major" })).toBe(true);
    expect(keysEqual(C, { tonic: "C", scale: "minor" })).toBe(false);
    expect(keysEqual({ tonic: "C#", scale: "major" }, { tonic: "Db", scale: "major" })).toBe(false);
    expect(keysEqual({ tonic: "D#", scale: "major" }, { tonic: "Eb", scale: "major" })).toBe(true);
  });
});

describe("effectiveSemis", () => {
  it("kürzester Weg, höchstens ± 6", () => {
    expect([0, 1, 5, 6, 7, 11, 12, 13].map(effectiveSemis)).toEqual([0, 1, 5, 6, -5, -1, 0, 1]);
    expect([-1, -5, -6, -7, -11, -12].map(effectiveSemis)).toEqual([-1, -5, -6, 5, 1, 0]);
  });
});

describe("transposeKey", () => {
  it("wählt die einfachere Schreibweise der neuen Tonika", () => {
    expect(transposeKey(C, 1)).toEqual({ tonic: "Db", scale: "major" });
    expect(transposeKey(C, 2)).toEqual({ tonic: "D", scale: "major" });
    expect(transposeKey({ tonic: "A", scale: "minor" }, 4)).toEqual({ tonic: "C#", scale: "minor" });
    expect(transposeKey({ tonic: "F", scale: "major" }, 1)).toEqual({ tonic: "Gb", scale: "major" });
    expect(transposeKey({ tonic: "B", scale: "major" }, 1)).toEqual({ tonic: "C", scale: "major" });
    expect(transposeKey(C, 0)).toEqual(C);
  });
});

describe("transposeChord", () => {
  it("Grundton in der Schreibweise der Tonart, Qualität/Optionen/Umkehrung/Voicing bleiben", () => {
    const c = makeChord("C", "maj7", { extensions: ["9"], inversion: 1, voicing: "drop2" });
    expect(transposeChord(c, 7, G)).toMatchObject({ root: "G", quality: "maj7", extensions: ["9"], inversion: 1, voicing: "drop2" });
    expect(transposeChord(makeChord("D", "7"), 1, { tonic: "Ab", scale: "major" }).root).toBe("Eb");
    expect(transposeChord(makeChord("D", "7"), 1, { tonic: "E", scale: "major" }).root).toBe("D#");
    // leiterfremd: aus der verwandten Tonart (♭VI in D = B♭)
    expect(transposeChord(makeChord("Ab", "maj"), 2, D).root).toBe("Bb");
  });

  it("Lage: höchstens ± 6 Halbtöne", () => {
    const c = makeChord("C", "maj", { octave: 4 });
    const up = transposeChord(c, 5, { tonic: "F", scale: "major" });
    expect(voiceChord(up)[0] - voiceChord(c)[0]).toBe(5);
    const down = transposeChord(c, 7, G);
    expect(voiceChord(down)[0] - voiceChord(c)[0]).toBe(-5);
    expect(down.octave).toBe(3);
    const b = transposeChord(makeChord("B", "m", { octave: 3 }), 1, C);
    expect(b).toMatchObject({ root: "C", octave: 4 });
  });

  it("bleibt im Lagenbereich (ganze Oktave zurück)", () => {
    const top = transposeChord(makeChord("B", "maj", { octave: 7 }), 1, C);
    expect(top).toMatchObject({ root: "C", octave: 7 });
    const bottom = transposeChord(makeChord("C", "maj", { octave: 1 }), -1, { tonic: "B", scale: "major" });
    expect(bottom).toMatchObject({ root: "B", octave: 1 });
  });

  it("Slash-Bass: als Akkordton bzw. in der Tonart", () => {
    expect(transposeChord(makeChord("D", "maj", { bass: "F#" }), 1, { tonic: "Eb", scale: "major" })).toMatchObject({ root: "Eb", bass: "G" });
    expect(transposeChord(makeChord("C", "maj", { bass: "Bb" }), 2, D)).toMatchObject({ root: "D", bass: "C" });
  });

  it("eigene Töne um dieselben Halbtöne, im MIDI-Bereich", () => {
    const c = makeChord("C", "maj", { customNotes: [48, 64, 67] });
    expect(transposeChord(c, 7, G).customNotes).toEqual([43, 59, 62]);
    expect(transposeChord(makeChord("G", "maj", { customNotes: [0, 127] }), -2, { tonic: "F", scale: "major" }).customNotes).toEqual([10, 125]);
    expect(transposeChord(makeChord("G", "maj", { customNotes: [5, 126] }), 3, { tonic: "Bb", scale: "major" }).customNotes).toEqual([8, 117]);
  });

  it("0 Halbtöne lässt den Akkord unverändert", () => {
    const c = makeChord("C#", "m");
    expect(transposeChord(c, 12, C)).toBe(c);
    expect(transposeChord(c, 0, C, { tonic: "C", scale: "minor" })).toBe(c);
  });

  it("enharmonischer Tonartwechsel ohne Halbtöne schreibt neu (D♯-Moll → E♭-Moll)", () => {
    const lead = makeChord("C##", "dim");
    const r = transposeChord(lead, 0, { tonic: "Eb", scale: "minor" }, { tonic: "D#", scale: "minor" });
    expect(r).toMatchObject({ root: "D", quality: "dim", octave: 4 });
    expect(voiceChord(r)).toEqual(voiceChord(lead));
  });
});

describe("pivotAnalysis", () => {
  it("deutet doppelt, wenn der Akkord in der vorigen Tonart leitereigen ist", () => {
    const am = makeChord("A", "m");
    const r = pivotAnalysis(am, C, G);
    expect(r?.before.roman).toBe("vi");
    expect(r?.after.roman).toBe("ii");
  });
  it("sonst null (auch bei gleicher Tonart)", () => {
    expect(pivotAnalysis(makeChord("D", "7"), C, G)).toBeNull();
    expect(pivotAnalysis(makeChord("A", "m"), C, C)).toBeNull();
  });
});

describe("Fuzz: Transponieren über alle Tonarten × Skalen", () => {
  const TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  // Tonarten, wie sie die App führt (normalizeKey), ohne Doppelte
  const keys = [...new Map(SCALES.flatMap((s) => TONICS.map((t) => normalizeKey({ tonic: t, scale: s.id }))).map((k) => [`${k.tonic}|${k.scale}`, k])).values()];
  const DOUBLE = /##|bb/;

  it("hin und zurück = Ausgangsstand (Töne, Lage), Abstand ± 6, keine Doppelvorzeichen", () => {
    const failures: string[] = [];
    for (const key of keys) {
      const chords = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
      chords.push(makeChord(key.tonic, "maj", { bass: transpose(key.tonic, "3M") }), makeChord(key.tonic, "m", { customNotes: [50, 60, 63] }));
      for (let s = -11; s <= 11; s++) {
        const target = transposeKey(key, s);
        const eff = effectiveSemis(s);
        for (const c of chords) {
          const t = transposeChord(c, s, target);
          const back = transposeChord(t, -s, key);
          const id = `${key.tonic} ${key.scale} ${s} ${c.root}${c.quality}`;
          if (s !== 0 && (DOUBLE.test(t.root) || DOUBLE.test(t.bass ?? ""))) failures.push(`${id}: Doppelvorzeichen ${t.root}/${t.bass}`);
          if (voiceChord(t).join() !== voiceChord(c).map((n) => n + eff).join()) failures.push(`${id}: Abstand`);
          if (voiceChord(back).join() !== voiceChord(c).join()) failures.push(`${id}: zurück`);
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 120_000);

  it("leitereigene Akkorde: Grundton wie die Palette der Zieltonart (transponierte bzw. beliebige Tonika gleicher Skala)", () => {
    const TONICS_12 = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    const failures: string[] = [];
    for (const key of keys) {
      const targets = [
        ...Array.from({ length: 22 }, (_, i) => (i < 11 ? i - 11 : i - 10)).map((s) => [s, transposeKey(key, s)] as const),
        ...TONICS_12.map((t) => normalizeKey({ tonic: t, scale: key.scale })).map((k) => [effectiveSemis(chroma(k.tonic) - chroma(key.tonic)), k] as const),
      ];
      for (const sevenths of [false, true]) {
        const src = diatonicChords(key, sevenths);
        for (const [s, target] of targets) {
          if (s === 0 && target.tonic === key.tonic) continue;
          const dst = diatonicChords(target, sevenths);
          src.forEach((c, i) => {
            const r = transposeChord(c, s, target, key);
            if (dst[i] && !DOUBLE.test(dst[i].root) && r.root !== dst[i].root) failures.push(`${key.tonic} ${key.scale} → ${target.tonic}: ${c.root}${c.quality} → ${r.root} (Palette ${dst[i].root})`);
          });
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Lage: Bewegung genau um den kürzesten Weg (Oktave 2–6)", () => {
    const failures: string[] = [];
    for (const key of keys.slice(0, 40)) {
      for (const c of diatonicChords(key, true)) {
        for (let octave = 2; octave <= 6; octave++) {
          for (let s = -11; s <= 11; s++) {
            const from = { ...c, octave };
            const d = voiceChord(transposeChord(from, s, transposeKey(key, s), key))[0] - voiceChord(from)[0];
            if (d !== effectiveSemis(s)) failures.push(`${c.root}${octave} ${s}: ${d}`);
          }
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 30_000);

  it("Schreibweise wie die Palette der Zieltonart (gleiche Tonklasse und Qualität, ohne 𝄫/𝄪 in der Palette)", () => {
    const failures: string[] = [];
    let total = 0;
    for (const key of keys) {
      const src = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
      for (let s = 1; s <= 11; s++) {
        const target = transposeKey(key, s);
        const dst = buildPalette(target, true).flatMap((r) => r.entries.map((e) => e.chord));
        for (const c of src) {
          const r = transposeChord(c, s, target, key);
          // die Palette führt manche Tonklassen in zwei Schreibweisen (z. B. C♯7 und D♭7) – eine davon genügt
          const m = dst.filter((d) => chroma(d.root) === chroma(r.root) && d.quality === r.quality).map((d) => d.root);
          if (!m.length || m.some((n) => DOUBLE.test(n))) continue;
          total++;
          if (!m.includes(r.root)) failures.push(`${key.tonic} ${key.scale} +${s} → ${target.tonic}: ${c.root}${c.quality} → ${r.root} (Palette ${m.join("/")})`);
        }
      }
    }
    // gemessen vor der Korrektur: Abweichungen v. a. in Ionisch ♯5, Lydisch ♯2 …; Ziel: keine
    expect({ total: total > 0, failures: failures.length, first: failures.slice(0, 10) }).toEqual({ total: true, failures: 0, first: [] });
  }, 60_000);

  /** Stufe des Grundtons in der Zieltonart nur mit Doppelvorzeichen schreibbar (♭VI in D♭-Dur = B𝄫)? */
  const needsDouble = (root: string, from: Key, to: Key) => {
    const spelled = scaleNotes(from).find((n) => chroma(n) === chroma(root)) ?? root;
    return DOUBLE.test(transpose(to.tonic, Interval.distance(from.tonic, spelled)));
  };

  // Ausnahme: Stufen, die in der Zieltonart Doppelvorzeichen bräuchten, werden ohne geschrieben (bewusst: keine
  // Doppelvorzeichen) und damit enharmonisch gedeutet (♭VI in D♭-Dur → A = ♯V).
  it("Stufen bleiben beim Transponieren in die transponierte Tonart gleich (mit fromKey)", () => {
    const failures: string[] = [];
    let unwritable = 0;
    let total = 0;
    for (const key of keys) {
      const chords = buildPalette(key, true).flatMap((r) => r.entries.map((e) => e.chord));
      for (let s = 1; s <= 11; s++) {
        const target = transposeKey(key, s);
        for (const c of chords) {
          total++;
          const t = transposeChord(c, s, target, key);
          if (DOUBLE.test(t.root)) failures.push(`${key.tonic} ${key.scale} → ${target.tonic}: ${t.root}`);
          const a = analyze(c, key).roman;
          const b = analyze(t, target).roman;
          if (a !== b && needsDouble(c.root, key, target)) {
            unwritable++;
            continue;
          }
          if (a !== b) failures.push(`${key.tonic} ${key.scale} → ${target.tonic}: ${c.root}${c.quality} ${a} ≠ ${t.root}${t.quality} ${b}`);
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // gemessen: 630 von 89 683 Fällen (0,7 %)
    expect(unwritable / total).toBeLessThan(0.01);
  }, 30_000);
});
