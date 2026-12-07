import { describe, expect, it } from "vitest";
import { EXTENSIONS, QUALITIES, VOICINGS, makeChord, sortExtensions, type Chord, type Extension, type VoicingId } from "./chords";
import { chroma, semitones } from "./notes";
import { buildPalette } from "./palette";
import { KEY_TONICS } from "./scales";
import { BASS_FLOOR, BASS_MIN, MAX_UPPER_OFFSET, normalizeLeadFields, upperValid, placeBass, rotationCount, splitVoices, upperVoices, voiceChord } from "./voicing";
import { transposeChord } from "./transpose";

// Kopie der alten Darstellung (vor dem getrennten Bass, Stand 2026-10-17) – sie muss byte-gleich bleiben.
const asc = (a: number, b: number) => a - b;

function invert(core: number[], inversion: number): number[] {
  const out = [...core];
  const n = Math.min(Math.max(inversion, 0), out.length - 1);
  for (let i = 0; i < n; i++) out[i] += 12;
  return out.sort(asc);
}

function dropVoice(notes: number[], fromTop: number): number[] {
  if (notes.length < 4) return notes;
  const out = [...notes];
  out[out.length - fromTop] -= 12;
  return out.sort(asc);
}

function quartal(pcs: number[]): number[] {
  const out = [pcs[0]];
  const remaining = pcs.slice(1);
  while (remaining.length) {
    const cur = out[out.length - 1];
    let bestIdx = 0;
    let bestInt = -1;
    let bestDist = Infinity;
    remaining.forEach((pc, idx) => {
      const int = ((pc - (cur % 12)) + 12) % 12 || 12;
      const dist = Math.abs(int - 5);
      if (dist < bestDist || (dist === bestDist && int > bestInt)) {
        bestDist = dist;
        bestInt = int;
        bestIdx = idx;
      }
    });
    out.push(cur + bestInt);
    remaining.splice(bestIdx, 1);
  }
  return out;
}

/** Umgekehrte Akkordtöne plus Optionen; alle Optionen werden gemeinsam oktaviert, bis die tiefste über dem höchsten Akkordton liegt. */
function invertWithExt(core: number[], inversion: number, ext: number[]): number[] {
  const inv = invert(core, inversion);
  if (!ext.length) return inv;
  const top = inv[inv.length - 1];
  const lowest = Math.min(...ext);
  const offset = lowest > top ? 0 : (Math.floor((top - lowest) / 12) + 1) * 12;
  return [...inv, ...ext.map((e) => e + offset)].sort(asc);
}

function shape(c: Chord, core: number[], ext: number[]): number[] {
  const nine = ext.find((s) => s >= 13 && s <= 15) ?? 14;
  const otherExt = ext.filter((s) => s !== nine);
  const seventh = core[3];
  switch (c.voicing) {
    case "close":
      return invertWithExt(core, c.inversion, ext);
    case "drop2":
      return dropVoice(invertWithExt(core, c.inversion, ext), 2);
    case "drop3":
      return dropVoice(invertWithExt(core, c.inversion, ext), 3);
    case "shell":
      return [core[0], core[1], core[3] ?? core[2], ...ext].sort(asc);
    // Dreiklänge (ohne 7): A = 3-5-9, B = 5-9-3 – jeweils ohne Grundton
    case "rootlessA":
      return (seventh === undefined
        ? [core[1], core[2], nine, ...otherExt]
        : [core[1], core[2], seventh, nine, ...otherExt]
      ).sort(asc);
    case "rootlessB":
      return (seventh === undefined
        ? [core[2], nine, core[1] + 12, ...otherExt.map((s) => s + 12)]
        : [seventh, nine, core[1] + 12, core[2] + 12, ...otherExt.map((s) => s + 12)]
      ).sort(asc);
    case "quartal":
      return quartal([...core, ...ext].map((s) => s % 12));
    case "spread":
      return [core[0] - 12, ...core.slice(2), core[1] + 12, ...ext].sort(asc);
  }
}

function legacyVoiceChord(c: Chord): number[] {
  if (c.customNotes?.length) return [...c.customNotes].sort(asc);
  // `octave` bezieht sich auf die Tonklasse des Grundtons, nicht auf die Schreibweise (Cb4 → 71)
  const base = 12 * (c.octave + 1) + chroma(c.root);
  const core = QUALITIES[c.quality].intervals.map(semitones);
  const ext = sortExtensions(c.extensions).map((e) => semitones(EXTENSIONS[e]));
  const notes = shape(c, core, ext).map((s) => base + s);
  if (c.bass) {
    const bassPc = chroma(c.bass);
    if (notes[0] % 12 !== bassPc) {
      let b = notes[0] - 1;
      while (((b % 12) + 12) % 12 !== bassPc) b--;
      notes.unshift(b);
    }
  }
  return notes;
}

const EXT_SETS: Extension[][] = [[], ["9"], ["b9", "13"], ["9", "11", "#11"], ["b9", "#9", "b13"]];

/** Palettenakkorde aller Tonarten (Dur, Moll, Dorisch, Harmonisch Moll; Drei- und Vierklänge), ohne Doppelte. */
function paletteChords(): Chord[] {
  const out: Chord[] = [];
  const seen = new Set<string>();
  for (const tonic of KEY_TONICS) {
    for (const scale of ["major", "minor", "dorian", "harmonicMinor"]) {
      for (const sevenths of [false, true]) {
        for (const row of buildPalette({ tonic, scale }, sevenths)) {
          for (const e of row.entries) {
            const id = `${e.chord.root}|${e.chord.quality}`;
            if (!seen.has(id)) out.push(e.chord);
            seen.add(id);
          }
        }
      }
    }
  }
  return out;
}

describe("voiceChord – alte Darstellung unverändert", () => {
  // Billiger Vergleich mit einer Sammel-Erwartung am Ende (über 200 000 einzelne `toEqual` brauchten
  // unter Last bis 43 s); Oktaven 1, 4, 7 – Ränder (Begrenzung auf den MIDI-Bereich) und Mitte, die Lage verschiebt
  // sonst nur.
  it("byte-gleich über Palettenakkorde × Voicings × Umkehrungen × Oktaven × Optionen × Slash-Bass", () => {
    let count = 0;
    const bad: string[] = [];
    for (const base of paletteChords()) {
      for (const voicing of VOICINGS) {
        for (const extensions of EXT_SETS) {
          for (let inversion = 0; inversion < 4; inversion++) {
            for (const octave of [1, 4, 7]) {
              for (const bass of [undefined, "E", "Bb"]) {
                const c: Chord = { ...base, voicing, extensions, inversion, octave, ...(bass ? { bass } : {}) };
                const a = voiceChord(c);
                const b = legacyVoiceChord(c);
                if (a.length !== b.length || a.some((x, i) => x !== b[i])) bad.push(`${JSON.stringify(c)}: ${a} statt ${b}`);
                count++;
              }
            }
          }
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(count).toBeGreaterThan(85_000);
  }, 120_000);
  it("unbekannte Felder der neuen Darstellung wirken ohne `split` nicht", () => {
    const c = makeChord("C", "maj7", { inversion: 2, rotation: 1, upper: [4, 7, 11], bassOctave: 1, top: 4 });
    expect(voiceChord(c)).toEqual(legacyVoiceChord(c));
  });
});

describe("voiceChord – neue Darstellung (Bass getrennt)", () => {
  it("C-Dur Eng: Bass eine Oktave unter den Oberstimmen", () => {
    expect(voiceChord(makeChord("C", "maj", { split: true }))).toEqual([48, 60, 64, 67]);
  });
  it("Umkehrung = Bass-Akkordton, die Oberstimmen bleiben vollständig", () => {
    expect(voiceChord(makeChord("C", "maj", { split: true, inversion: 1 }))).toEqual([40, 60, 64, 67]);
    expect(voiceChord(makeChord("G", "7", { split: true, inversion: 3, octave: 3 }))).toEqual([41, 55, 59, 62, 65]);
  });
  it("Slash-Bass geht der Umkehrung vor", () => {
    expect(splitVoices(makeChord("C", "maj", { split: true, bass: "D", inversion: 2 })).bass % 12).toBe(2);
  });
  it("Rootless mit Bass darunter (Klaviersatz)", () => {
    const { bass, upper } = splitVoices(makeChord("C", "7", { split: true, voicing: "rootlessA", extensions: ["9"] }));
    expect(upper).toEqual([64, 67, 70, 74]);
    expect(bass).toBe(48);
  });
  it("Anordnung dreht die Oberstimmen, der Bass bleibt", () => {
    expect(voiceChord(makeChord("C", "maj", { split: true, rotation: 1 }))).toEqual([48, 64, 67, 72]);
    expect(upperVoices(makeChord("C", "maj7", { split: true, voicing: "shell", rotation: 2 }))).toEqual([71, 72, 76]);
  });
  it("Anordnung bei Drop 2 wie die Umkehrungen der alten Darstellung", () => {
    for (let r = 0; r < 4; r++) {
      const c = makeChord("D", "m7", { voicing: "drop2", octave: 3 });
      expect(upperVoices({ ...c, split: true, rotation: r })).toEqual(legacyVoiceChord({ ...c, inversion: r }));
    }
  });
  it("Bass-Oktave: gesetzt, aber nie näher als eine Oktave an den Oberstimmen", () => {
    const c = makeChord("C", "maj", { split: true });
    expect(voiceChord({ ...c, bassOctave: 2 })[0]).toBe(36);
    expect(voiceChord({ ...c, bassOctave: 4 })[0]).toBe(48);
    expect(placeBass(0, undefined, 40)).toBeGreaterThanOrEqual(BASS_MIN);
    // sehr tiefe Oberstimmen: der Bass bleibt darunter, notfalls unter BASS_MIN
    expect(placeBass(0, undefined, 30)).toBeLessThanOrEqual(30);
  });
  it("gespeicherte Oberstimmen aus `upper` (Satz bzw. gespielt); Ungültiges fällt auf die Anordnung zurück", () => {
    const c = makeChord("A", "m", { split: true, octave: 4, upper: [3, 7, 15] });
    expect(voiceChord(c)).toEqual([57, 72, 76, 84]);
    expect(voiceChord({ ...c, upper: [3, 6, 15] })).toEqual(voiceChord({ ...c, upper: undefined }));
    // gespielte Oberstimmen gelten in jedem Voicing (vorher nur der Satz bei „Eng“)
    expect(voiceChord({ ...c, voicing: "drop2" })).toEqual([57, 72, 76, 84]);
    expect(voiceChord({ ...c, upper: [7, 12, 15, 19, 24] })).toEqual([57, 76, 81, 84, 88, 93]);
  });
  it("upperValid: nur Akkordtöne, streng aufsteigend, tiefster 0–11, Grenzen", () => {
    const am = makeChord("A", "m7", { split: true, octave: 3 });
    expect(upperValid(am, [3, 7, 10, 12])).toBe(true);
    expect(upperValid(am, [3, 7, 11])).toBe(false); // große Septime ist kein Akkordton von Am7
    expect(upperValid(am, [7, 3])).toBe(false);
    expect(upperValid(am, [3, 3])).toBe(false);
    expect(upperValid(am, [15, 19])).toBe(false);
    expect(upperValid(am, [])).toBe(false);
    expect(upperValid(am, [0, 3.5])).toBe(false);
    expect(upperValid(am, [3, MAX_UPPER_OFFSET + 3])).toBe(false);
    expect(upperValid({ ...am, octave: 7 }, [3, 55])).toBe(false); // über MIDI 127
    expect(upperValid(makeChord("C", "maj", { extensions: ["9"] }), [2, 4, 7])).toBe(true); // Option zählt
  });
  it("eigene Töne gehen vor", () => {
    expect(voiceChord(makeChord("C", "maj", { split: true, customNotes: [67, 48, 64] }))).toEqual([48, 64, 67]);
  });
  it("Zahl der Anordnungen", () => {
    expect(rotationCount(makeChord("C", "maj7"))).toBe(4);
    expect(rotationCount(makeChord("C", "maj7", { voicing: "shell" }))).toBe(3);
    expect(rotationCount(makeChord("C", "maj7", { voicing: "rootlessA" }))).toBe(1);
  });
  it("Bass immer mindestens eine Oktave unter den Oberstimmen (außer an der Untergrenze)", () => {
    for (const base of paletteChords().slice(0, 400)) {
      for (const voicing of VOICINGS as VoicingId[]) {
        for (let octave = 2; octave <= 6; octave++) {
          for (let inversion = 0; inversion < 4; inversion++) {
            const c: Chord = { ...base, voicing, octave, inversion, split: true, rotation: inversion };
            const { bass, upper } = splitVoices(c);
            if (bass >= BASS_MIN + 12) expect(upper[0] - bass).toBeGreaterThanOrEqual(12);
            // nie über den Oberstimmen; unter BASS_MIN nur, wenn die Oberstimmen selbst so tief liegen
            expect(bass).toBeLessThanOrEqual(upper[0]);
            if (upper[0] >= BASS_MIN + 11) expect(bass).toBeGreaterThanOrEqual(BASS_MIN);
            const core = QUALITIES[c.quality].intervals.map(semitones);
            expect(bass % 12).toBe((chroma(c.root) + core[Math.min(inversion, core.length - 1)]) % 12);
          }
        }
      }
    }
  }, 30_000);
});

describe("Bass-Lage und „Weit“ in der neuen Darstellung", () => {
  for (const voicing of ["drop3", "spread"] as const) {
    it(`${voicing}, Lage 2: der Bass liegt nie über dem tiefsten Oberstimmen-Ton`, () => {
      for (const base of paletteChords().slice(0, 200)) {
        for (let inversion = 0; inversion < 4; inversion++) {
          const { bass, upper } = splitVoices({ ...base, voicing, octave: 2, inversion, split: true });
          // Ausnahme an der Untergrenze A0: eine Oktave tiefer läge der Bass unter BASS_FLOOR
          if (bass - 12 >= BASS_FLOOR) expect(bass, JSON.stringify(base)).toBeLessThanOrEqual(upper[0]);
          else expect(bass, JSON.stringify(base)).toBeLessThan(BASS_FLOOR + 12);
        }
      }
    });
  }
  it("Transponieren an der Bass-Untergrenze: alle Stimmen um denselben Abstand (E1 → E♭1)", () => {
    const c = makeChord("E", "maj", { split: true, octave: 3, bassOctave: 1 }); // E1 | E3 G♯3 B3
    expect(voiceChord(c)[0]).toBe(28);
    const t = transposeChord(c, -1, { tonic: "Eb", scale: "major" }, { tonic: "E", scale: "major" });
    expect(voiceChord(t)).toEqual(voiceChord(c).map((n) => n - 1));
  });
  it("Transponieren an der Bass-Untergrenze: eine gesetzte Bass-Oktave klingt, wie sie ist (E1 → E♭1)", () => {
    const c = makeChord("Eb", "maj", { split: true, octave: 3, bassOctave: 1 });
    expect(voiceChord(c)[0]).toBe(27);
    expect(placeBass(3, 1, 51)).toBe(27);
  });
  it("gesetzte Bass-Oktave bleibt, solange der Bass unter den Oberstimmen liegt (eingespielt: E3 | G3 C4 E4)", () => {
    const c = makeChord("C", "maj", { split: true, inversion: 1, octave: 3, rotation: 2, bassOctave: 3 });
    expect(voiceChord(c)).toEqual([52, 55, 60, 64]);
    // nicht über bzw. auf dem tiefsten Oberstimmen-Ton
    expect(voiceChord({ ...c, bassOctave: 4 })[0]).toBe(52);
    expect(voiceChord({ ...c, rotation: 1 })[0]).toBe(40);
  });
  it("Lage 1 (Datei, Transponieren an MIN_OCTAVE): der Bass nie unter A0", () => {
    // vorher: C-Dur Lage 1, Umkehrung 1 → Bass E0 = 16; Cm7 → E♭0 = 15
    expect(splitVoices(makeChord("C", "maj", { split: true, octave: 1, inversion: 1 })).bass).toBeGreaterThanOrEqual(BASS_FLOOR);
    expect(splitVoices(makeChord("C", "m7", { split: true, octave: 1, inversion: 1 })).bass).toBeGreaterThanOrEqual(BASS_FLOOR);
    for (const base of paletteChords().slice(0, 300)) {
      for (const voicing of VOICINGS as VoicingId[]) {
        for (let inversion = 0; inversion < 4; inversion++) {
          for (const bassOctave of [undefined, 0, 1]) {
            const c: Chord = { ...base, voicing, octave: 1, inversion, split: true, ...(bassOctave === undefined ? {} : { bassOctave }) };
            expect(splitVoices(c).bass, JSON.stringify(c)).toBeGreaterThanOrEqual(BASS_FLOOR);
          }
        }
      }
    }
    const e = makeChord("E", "maj", { split: true, octave: 2, inversion: 1 });
    const t = transposeChord(e, -6, { tonic: "Bb", scale: "major" }, { tonic: "E", scale: "major" });
    expect(voiceChord(t)[0]).toBeGreaterThanOrEqual(BASS_FLOOR);
  }, 30_000);
  it("„Weit“: der tiefe Grundton ist die Bass-Stimme (kein doppelter tiefer Grundton)", () => {
    expect(voiceChord(makeChord("C", "maj7", { split: true, voicing: "spread" }))).toEqual([48, 67, 71, 76]);
    expect(upperVoices(makeChord("C", "maj7", { split: true, voicing: "spread" }))).toEqual([67, 71, 76]);
    // Umkehrung: Terz im Bass, Oberstimmen bleiben
    expect(voiceChord(makeChord("C", "maj7", { split: true, voicing: "spread", inversion: 1 }))).toEqual([52, 67, 71, 76]);
    // alte Darstellung unverändert
    expect(voiceChord(makeChord("C", "maj7", { voicing: "spread" }))).toEqual([48, 67, 71, 76]);
  });
});

describe("normalizeLeadFields: Felder passend zum Akkord, gleicher Klang", () => {
  it("Anordnung begrenzt, ungültiger Satz und Spitzenton entfallen, sonst derselbe Akkord", () => {
    for (const base of paletteChords().slice(0, 300)) {
      for (const voicing of VOICINGS as VoicingId[]) {
        const c: Chord = { ...base, voicing, split: true, rotation: 5, upper: [0, 0, 0], top: 1 };
        const n = normalizeLeadFields(c);
        expect(voiceChord(n)).toEqual(voiceChord(c));
        expect(n.rotation ?? 0).toBeLessThan(rotationCount(n));
        expect(n.upper).toBeUndefined();
      }
    }
    const ok = makeChord("C", "maj7", { split: true, rotation: 2, top: 4 });
    expect(normalizeLeadFields(ok)).toBe(ok);
  });
});
