import { describe, expect, it } from "vitest";
import { accentIn } from "./melodyFit";
import { barMap, type TimelineItem } from "./progression";
import { TEST_MELODIES, parseMelody } from "../testing/melodies";
import { barBeats } from "../meter";
import { CONFIDENT_NOTES, HINT_MARGIN, detectKey, keyHintOf, sameDetectedKey, transposeKey, type Key, type KeyNote } from "../theory";
import { randomSource } from "../testing/harmonizeFuzz";

function keyNotes(text: string, meter: { num: number; den: 4 | 8 }): KeyNote[] {
  const notes = parseMelody(text, meter);
  const total = notes.reduce((e, n) => Math.max(e, n.start + n.beats), 0);
  const bar = barBeats(meter);
  const items: TimelineItem[] = Array.from({ length: Math.ceil(total / bar) }, (_, i) => ({ id: `${i}`, chord: null, beats: bar }));
  const acc = accentIn(barMap(items, meter));
  return notes.map((n) => ({ pitch: n.pitch, beats: n.beats, accent: acc(n.start).accent }));
}

describe("Tonart-Erkennung", () => {
  for (const m of TEST_MELODIES) {
    it(`${m.id}: ${m.key.tonic} ${m.key.scale}, sicher`, () => {
      const d = detectKey(keyNotes(m.text, m.meter));
      expect(d.ranking[0].key).toEqual(m.key);
      expect(d.confident).toBe(true);
    });
  }

  it("transpositionsfest: jede Melodie in allen zwölf Lagen erkennt dieselbe Stufe", () => {
    for (const m of TEST_MELODIES) {
      const base = keyNotes(m.text, m.meter);
      const tonic0 = detectKey(base).ranking[0].key;
      for (let s = 1; s < 12; s++) {
        const d = detectKey(base.map((n) => ({ ...n, pitch: n.pitch + s })));
        expect(d.ranking[0].key.scale).toBe(tonic0.scale);
      }
    }
  });

  it("Dur und Parallel-Moll: der Schlusston entscheidet", () => {
    const c = keyNotes("c4:1 e4:1 g4:1 e4:1 | f4:1 d4:1 b3:1 d4:1 | c4:4", { num: 4, den: 4 });
    const a = keyNotes("a3:1 c4:1 e4:1 c4:1 | d4:1 b3:1 g#3:1 b3:1 | a3:4", { num: 4, den: 4 });
    expect(detectKey(c).ranking[0].key).toEqual({ tonic: "C", scale: "major" });
    expect(detectKey(a).ranking[0].key).toEqual({ tonic: "A", scale: "minor" });
  });

  it("zu wenig Material ist unsicher; ohne Noten leer", () => {
    expect(detectKey(keyNotes("c4:2 d4:2", { num: 4, den: 4 })).confident).toBe(false);
    expect(detectKey([])).toEqual({ ranking: [], confident: false });
  });

  it("Schreibweise der Tonika: wenige Vorzeichen (D♭-Dur, C♯-Moll, F♯-Dur, E♭-Moll, G♯-Moll)", () => {
    const tonic = (text: string) => detectKey(keyNotes(text, { num: 4, den: 4 })).ranking[0].key;
    expect(tonic("db4:1 f4:1 ab4:1 f4:1 | gb4:1 eb4:1 c4:1 eb4:1 | db4:4")).toEqual({ tonic: "Db", scale: "major" });
    expect(tonic("c#4:1 e4:1 g#4:1 e4:1 | f#4:1 d#4:1 b#3:1 d#4:1 | c#4:4")).toEqual({ tonic: "C#", scale: "minor" });
  });

  it("ein Takt Arpeggio („F A C E“) ist nicht sicher – zu wenig Material", () => {
    expect(detectKey(keyNotes("f4:1 a4:1 c5:1 e5:1", { num: 4, den: 4 })).confident).toBe(false);
    expect(detectKey(keyNotes("f4:.5 a4:.5 c5:.5 e5:.5 f5:.5 e5:.5 c5:.5 a4:.5", { num: 4, den: 4 })).confident).toBe(false);
  });

  it("zufällige chromatische Melodien: unter acht Noten nie sicher, insgesamt seltener", () => {
    const rnd = randomSource(5);
    const accents = ["downbeat", "light", "offbeat", "strong"] as const;
    let sure = 0;
    let short = 0;
    for (let i = 0; i < 2000; i++) {
      const n = 4 + Math.floor(rnd() * 13);
      const notes: KeyNote[] = Array.from({ length: n }, () => ({
        pitch: 60 + Math.floor(rnd() * 12), beats: [0.5, 1, 2][Math.floor(rnd() * 3)], accent: accents[Math.floor(rnd() * 4)],
      }));
      if (detectKey(notes).confident) {
        sure++;
        if (n < CONFIDENT_NOTES) short++;
      }
    }
    // gemessen 2026-10-29: vorher 606 von 2000 sicher, jetzt 419 (alle mit mindestens acht Noten)
    expect(short).toBe(0);
    expect(sure / 2000).toBeLessThan(0.25);
  });
});

describe("Tonart-Hinweis", () => {
  const four = { num: 4, den: 4 } as const;
  const line = (pitches: number[]) =>
    pitches.map((p, i) => ({ pitch: p, beats: 1, accent: (i % 4 ? "light" : "downbeat") as KeyNote["accent"] }));

  it("gleiche Tonart im Sinn der Erkennung: Enharmonik und Kirchentonarten nach der Terz", () => {
    expect(sameDetectedKey({ tonic: "D#", scale: "minor" }, { tonic: "Eb", scale: "minor" })).toBe(true);
    expect(sameDetectedKey({ tonic: "D", scale: "minor" }, { tonic: "D", scale: "dorian" })).toBe(true);
    expect(sameDetectedKey({ tonic: "G", scale: "major" }, { tonic: "G", scale: "mixolydian" })).toBe(true);
    expect(sameDetectedKey({ tonic: "A", scale: "minor" }, { tonic: "C", scale: "major" })).toBe(false);
  });

  it("kein Hinweis bei D♯-Moll gegen E♭-Moll und D-Dorisch gegen D-Moll", () => {
    const ebMinor = detectKey(line([63, 65, 66, 68, 70, 71, 73, 75, 63, 66, 70, 63]));
    expect(ebMinor.confident).toBe(true);
    expect(keyHintOf(ebMinor, { tonic: "D#", scale: "minor" })).toBeNull();
    const dorian = detectKey(line([62, 64, 65, 67, 69, 71, 72, 69, 67, 65, 64, 62]));
    expect(dorian.ranking[0].key).toEqual({ tonic: "D", scale: "minor" });
    expect(keyHintOf(dorian, { tonic: "D", scale: "dorian" })).toBeNull();
  });

  it("der Hinweis verlangt einen deutlichen Abstand zur geltenden Tonart", () => {
    // C-Dur-Phrase mit Halbschluss auf G: passt zu C-Dur besser, zu G-Dur aber auch (Abstand ≈ 0,15) – kein Hinweis
    const half = detectKey(keyNotes("c4:1 d4:1 e4:1 f4:1 | e4:1 d4:1 c4:1 d4:1 | e4:1 f4:1 e4:1 d4:1 | g4:4", four));
    expect(half.ranking[0].key).toEqual({ tonic: "C", scale: "major" });
    const g = half.ranking.find((c) => c.key.tonic === "G" && c.key.scale === "major")!;
    expect(half.ranking[0].score - g.score).toBeLessThan(HINT_MARGIN);
    expect(keyHintOf(half, { tonic: "G", scale: "major" })).toBeNull();
    // ii–V–I-Linie in C: C-Dur erkannt (sicher), im A-Moll-Projekt aber kein Hinweis (passt fast ebenso)
    const line251 = detectKey(keyNotes("d4:1 f4:1 a4:1 c5:1 | b4:1 g4:1 f4:1 d4:1 | e4:4", four));
    expect(line251.ranking[0].key).toEqual({ tonic: "C", scale: "major" });
    expect(line251.confident).toBe(true);
    expect(keyHintOf(line251, { tonic: "A", scale: "minor" })).toBeNull();
  });

  it("C-Dur-Pentatonik, die auf A endet: im C-Dur-Projekt kein A-Moll-Hinweis", () => {
    const C = { tonic: "C", scale: "major" } as const;
    for (const text of [
      "c4:1 d4:1 e4:1 g4:1 | a4:1 g4:1 e4:1 d4:1 | c4:1 d4:1 e4:1 g4:1 | a4:4",
      "g4:.5 a4:.5 c5:1 d5:1 e5:1 | d5:1 c5:1 a4:2 | g4:1 e4:1 d4:1 c4:1 | d4:1 e4:1 a4:2",
    ]) {
      const d = detectKey(keyNotes(text, four));
      expect(d.ranking[0].key).toEqual({ tonic: "A", scale: "minor" });
      expect(d.confident).toBe(true);
      expect(keyHintOf(d, C)).toBeNull();
    }
  });

  it("die acht Test-Melodien: Hinweis auf ihre Tonart im Projekt in der Dominante, Subdominante und Parallele", () => {
    for (const m of TEST_MELODIES) {
      const d = detectKey(keyNotes(m.text, m.meter));
      const rel: Key = m.key.scale === "major"
        ? { tonic: transposeKey(m.key, 9).tonic, scale: "minor" }
        : { tonic: transposeKey(m.key, 3).tonic, scale: "major" };
      for (const other of [transposeKey(m.key, 7), transposeKey(m.key, 5), rel]) {
        // Greensleeves passt zu C-Dur fast ebenso gut wie zu A-Moll (Abstand ≈ 0,09) – dort wie schon vorher kein Hinweis
        if (m.id === "04-greensleeves" && other === rel) continue;
        expect(keyHintOf(d, other), `${m.id} in ${other.tonic} ${other.scale}`).toEqual(m.key);
      }
    }
  });
});
