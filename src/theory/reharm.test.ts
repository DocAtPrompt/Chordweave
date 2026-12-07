import { describe, expect, it } from "vitest";
import { chordSymbol, makeChord, type Chord, type Quality } from "./chords";
import { simpleName, transpose as transposeName } from "./notes";
import { reharmonize, type ReharmRule, type ReharmVariant } from "./reharm";
import { diatonicChords } from "./diatonic";
import { normalizeKey, scaleNotes, type Key } from "./scales";

const C: Key = { tonic: "C", scale: "major" };
const Am: Key = { tonic: "A", scale: "minor" };
const ch = (root: string, q: Quality = "maj") => makeChord(root, q);
const syms = (cs: Chord[]) => cs.map(chordSymbol).join(" ");
const sum = (b: number[]) => b.reduce((s, x) => s + x, 0);

function run(chords: Chord[], beats: number[], next: Chord | null = null, key: Key = C) {
  return reharmonize({ chords, beats, next }, key);
}
const rule = (vs: ReharmVariant[], r: ReharmRule) => vs.find((v) => v.rule === r);

const II_V_I = [ch("D", "m7"), ch("G", "7"), ch("C", "maj7")];

describe("reharmonize", () => {
  it("erhält in jeder Variante die Gesamtlänge und markiert Änderungen", () => {
    for (const [chords, beats, next] of [
      [II_V_I, [4, 4, 4], null],
      [[ch("C", "maj7"), ch("F", "maj7")], [4, 4], ch("G", "7")],
      [[ch("A", "7"), ch("D", "m7"), ch("G", "7")], [2, 2, 4], ch("C", "maj7")],
    ] as [Chord[], number[], Chord | null][]) {
      for (const v of run(chords, beats, next)) {
        expect(sum(v.beats), v.rule).toBe(sum(beats));
        expect(v.chords).toHaveLength(v.beats.length);
        expect(v.changed).toHaveLength(v.chords.length);
        expect(v.changed.some(Boolean)).toBe(true);
        expect(v.reasons.length).toBeGreaterThan(0);
      }
    }
  });

  it("Tritonus-Substitution ersetzt Dominanten mit Quintfall-Auflösung", () => {
    const v = rule(run(II_V_I, [4, 4, 4]), "tritoneSub")!;
    expect(syms(v.chords)).toBe("Dm7 D♭7 Cmaj7");
    expect(v.changed).toEqual([false, true, false]);
    expect(v.reasons).toEqual([{ kind: "tritoneSub", sub: v.chords[1], original: II_V_I[1], seventh: "F", third: "B" }]);
    // Auflösung auf den Folgeakkord außerhalb des Bereichs
    expect(syms(rule(run([ch("A", "7")], [4], ch("D", "m7")), "tritoneSub")!.chords)).toBe("E♭7");
    // keine Dominante bzw. keine Quintfall-Auflösung
    expect(rule(run([ch("C", "maj7"), ch("F", "maj7")], [4, 4]), "tritoneSub")).toBeUndefined();
    expect(rule(run([ch("G", "7"), ch("A", "m7")], [4, 4]), "tritoneSub")).toBeUndefined();
  });

  it("schiebt ii–V vor Ziele ein und ergänzt fehlende Glieder", () => {
    const v = rule(run([ch("C", "maj7"), ch("F", "maj7")], [4, 4]), "insertIIV")!;
    expect(syms(v.chords)).toBe("Cmaj7 Gm7 C7 Fmaj7");
    expect(v.beats).toEqual([2, 1, 1, 4]);
    // in Moll-Ziel halbvermindertes ii
    expect(syms(rule(run([ch("C", "maj7")], [4], ch("A", "m7")), "insertIIV")!.chords)).toBe("Cmaj7 Bm7♭5 E7");
    // vorhandene Dominante: nur ii davor; vorhandenes ii: V dahinter
    expect(syms(rule(run([ch("G", "7")], [4], ch("C", "maj7")), "insertIIV")!.chords)).toBe("Dm7 G7");
    expect(syms(rule(run([ch("D", "m7")], [4], ch("C", "maj7")), "insertIIV")!.chords)).toBe("Dm7 G7");
  });

  it("setzt kein ii–V vor Dominanten und verdoppelt kein vorhandenes ii", () => {
    expect(rule(run(II_V_I, [4, 4, 4]), "insertIIV")).toBeUndefined();
    expect(syms(rule(run([ch("A", "m7"), ch("G", "7"), ch("C", "maj7")], [4, 4, 4]), "insertIIV")!.chords)).toBe("Am7 Dm7 G7 Cmaj7");
  });

  it("teilt keine zu kurzen Akkorde und überspringt verminderte Ziele", () => {
    expect(rule(run([ch("C", "maj7"), ch("F", "maj7")], [2, 4]), "insertIIV")).toBeUndefined();
    expect(rule(run([ch("C", "maj7")], [4], ch("C#", "dim7")), "insertIIV")).toBeUndefined();
    expect(rule(run([ch("C", "maj7")], [1], ch("F", "maj7")), "chromaticApproach")).toBeUndefined();
  });

  it("tauscht leitereigene Stufen modal aus", () => {
    const v = rule(run([ch("C", "maj7"), ch("F", "maj7"), ch("G", "7")], [4, 4, 4]), "modalInterchange")!;
    expect(syms(v.chords)).toBe("Cmaj7 Fm7 G7");
    expect(syms(rule(run([ch("A", "m"), ch("D", "m"), ch("C")], [4, 4, 4]), "modalInterchange")!.chords)).toBe("A♭ D° C");
    expect(syms(rule(run([ch("A", "m7"), ch("D", "m7")], [4, 4], null, Am), "modalInterchange")!.chords)).toBe("Am7 D7");
    expect(rule(run([ch("C", "maj7"), ch("G", "7")], [4, 4]), "modalInterchange")).toBeUndefined();
  });

  it("nähert sich Zielen chromatisch von oben", () => {
    const v = rule(run([ch("D", "m7")], [4], ch("C", "maj7")), "chromaticApproach")!;
    expect(syms(v.chords)).toBe("Dm7 D♭7");
    expect(v.beats).toEqual([3, 1]);
    // schon die Annäherung selbst: keine Variante
    expect(rule(run([ch("Db", "7")], [4], ch("C", "maj7")), "chromaticApproach")).toBeUndefined();
  });

  it("Coltrane-Substitution über ii–V–I", () => {
    const v = rule(run(II_V_I, [4, 4, 4]), "coltrane")!;
    expect(syms(v.chords)).toBe("E♭7 A♭maj7 B7 Emaj7 G7 Cmaj7");
    expect(v.beats).toEqual([2, 2, 2, 2, 2, 2]);
    const long = rule(run(II_V_I, [4, 4, 8]), "coltrane")!;
    expect(syms(long.chords)).toBe("Dm7 E♭7 A♭maj7 B7 Emaj7 G7 Cmaj7");
    expect(long.beats).toEqual([2, 2, 2, 2, 2, 2, 4]);
    // zu wenig Platz bzw. Moll-Ziel
    expect(rule(run([ch("G", "7"), ch("C", "maj7")], [4, 4]), "coltrane")).toBeUndefined();
    expect(rule(run([ch("E", "7"), ch("A", "m7")], [8, 8]), "coltrane")).toBeUndefined();
  });

  it("liefert ohne Anwendungsfall keine Varianten und ist robust bei leeren Eingaben", () => {
    expect(run([ch("C")], [4])).toEqual([]);
    expect(reharmonize({ chords: [], beats: [], next: null }, C)).toEqual([]);
    expect(reharmonize({ chords: [ch("C")], beats: [], next: null }, C)).toEqual([]);
  });
});

// alle wählbaren Grundtöne (wie src/ui/keys.ts)
const ALL_TONICS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
const Db: Key = { tonic: "Db", scale: "major" };
const Fm: Key = { tonic: "F", scale: "minor" };

describe("reharmonize – Schreibweise in ♭-Tonarten", () => {
  it("Tritonus-Substitut ohne Doppelvorzeichen", () => {
    expect(syms(rule(run([ch("Ab", "7"), ch("Db", "maj7")], [4, 4], null, Db), "tritoneSub")!.chords)).toBe("D7 D♭maj7");
    expect(syms(rule(run([ch("Eb", "7"), ch("Ab")], [4, 4], null, Fm), "tritoneSub")!.chords)).toBe("A7 A♭");
    expect(syms(rule(run([ch("Db", "7"), ch("Gb", "maj7")], [4, 4], null, { tonic: "Gb", scale: "major" }), "tritoneSub")!.chords)).toBe("G7 G♭maj7");
    // D♭7 als Tritonus-Substitut von G7 in C bleibt D♭7
    expect(syms(rule(run(II_V_I, [4, 4, 4]), "tritoneSub")!.chords)).toBe("Dm7 D♭7 Cmaj7");
  });

  it("chromatische Annäherung ohne C♭/E♭♭", () => {
    expect(syms(rule(run([ch("C", "maj7")], [4], ch("Bb", "maj7")), "chromaticApproach")!.chords)).toBe("Cmaj7 B7");
    expect(syms(rule(run([ch("Ab", "7")], [4], ch("Db", "maj7"), Db), "chromaticApproach")!.chords)).toBe("A♭7 D7");
    expect(syms(rule(run([ch("Bb", "7")], [4], ch("Eb", "m7"), { tonic: "Bb", scale: "major" }), "chromaticApproach")!.chords)).toBe("B♭7 E7");
  });

  it("Modal Interchange ohne Doppelvorzeichen, leitereigene Namen bleiben", () => {
    expect(syms(rule(run([ch("Bb", "m"), ch("Db")], [4, 4], null, Db), "modalInterchange")!.chords)).toBe("A D♭");
    expect(syms(rule(run([ch("F", "m"), ch("Db")], [4, 4], null, Db), "modalInterchange")!.chords)).toBe("E D♭");
    // iv in G♭: C♭m ist leitereigen geschrieben
    expect(syms(rule(run([ch("Cb"), ch("Gb")], [4, 4], null, { tonic: "Gb", scale: "major" }), "modalInterchange")!.chords)).toBe("C♭m G♭");
  });

  it("Coltrane in D♭ ohne F♭/B♭♭", () => {
    const v = rule(run([ch("Eb", "m7"), ch("Ab", "7"), ch("Db", "maj7")], [4, 4, 4], null, Db), "coltrane")!;
    expect(syms(v.chords)).toBe("E7 Amaj7 C7 Fmaj7 A♭7 D♭maj7");
    expect(v.reasons).toEqual([{ kind: "coltrane", tonic: "Db", flatSix: "A", three: "F" }]);
  });

  it("kein Grundton mit Doppelvorzeichen oder leiterfremdem F♭/C♭/E♯/B♯ in allen Tonarten", () => {
    for (const tonic of ALL_TONICS) {
      for (const scale of ["major", "minor", "dorian", "mixolydian"]) {
        const key = normalizeKey({ tonic, scale });
        const notes = scaleNotes(key);
        const at = (semis: string, q: Quality) => makeChord(simpleName(transposeName(key.tonic, semis), notes), q);
        const dia = diatonicChords(key, true);
        const inputs: [Chord[], number[], Chord | null][] = [
          [[at("2M", "m7"), at("5P", "7"), at("1P", "maj7")], [4, 4, 4], null],
          [[at("1P", "maj7"), at("4P", "maj7"), at("6M", "m7"), at("3M", "m7")], [4, 4, 4, 4], at("5P", "7")],
          [[at("6m", "maj7"), at("7m", "7"), at("3m", "maj7")], [4, 4, 4], at("6m", "maj7")],
          ...dia.map((d, i): [Chord[], number[], Chord | null] => [[d, dia[(i + 1) % 7]], [4, 4], dia[(i + 2) % 7]]),
        ];
        for (const [chords, beats, next] of inputs) {
          for (const v of run(chords, beats, next, key)) {
            const label = `${tonic} ${scale} ${v.rule}: ${syms(v.chords)}`;
            expect(JSON.stringify(v.reasons), label).not.toMatch(/"[A-G](##|bb)"/);
            v.chords.forEach((c, i) => {
              if (!v.changed[i]) return;
              expect(c.root, label).not.toMatch(/##|bb/);
              if (/^(Fb|Cb|E#|B#)$/.test(c.root)) expect(notes, label).toContain(c.root);
            });
          }
        }
      }
    }
  });

  it("ii–V in Kreuz-Tonarten ohne Doppelvorzeichen", () => {
    const Cs = { tonic: "C#", scale: "major" };
    expect(syms(rule(run([ch("C#", "maj7"), ch("E#", "m7")], [4, 4], null, Cs), "insertIIV")!.chords)).toBe("C♯maj7 Gm7♭5 B♯7 E♯m7");
    const Fs = { tonic: "F#", scale: "major" };
    expect(syms(rule(run([ch("F#", "maj7"), ch("A#", "m7")], [4, 4], null, Fs), "insertIIV")!.chords)).toBe("F♯maj7 Cm7♭5 E♯7 A♯m7");
  });

  it("Tritonus-Text ohne Doppelvorzeichen", () => {
    const v = rule(run([ch("D#", "7"), ch("G#", "m7")], [4, 4], null, { tonic: "B", scale: "major" }), "tritoneSub")!;
    expect(v.reasons[0]).toMatchObject({ kind: "tritoneSub", seventh: "C#", third: "G" });
  });

  it("Coltrane in F♯: Großterz-Ziele passend zur Dominante geschrieben", () => {
    const v = rule(run([ch("G#", "m7"), ch("C#", "7"), ch("F#", "maj7")], [4, 4, 4], null, { tonic: "F#", scale: "major" }), "coltrane")!;
    expect(syms(v.chords)).toBe("A7 Dmaj7 F7 B♭maj7 C♯7 F♯maj7");
    expect(v.reasons).toEqual([{ kind: "coltrane", tonic: "F#", flatSix: "D", three: "Bb" }]);
  });
});

describe("reharmonize – Grenzfälle", () => {
  it("Coltrane: Ziel darf kein Dominantseptakkord sein", () => {
    const v = rule(run([ch("A", "7"), ch("D", "7"), ch("G", "7")], [8, 8, 8]), "coltrane");
    expect(v).toBeUndefined();
  });

  it("insertIIV tonikalisiert keine halbverminderten Akkorde", () => {
    const v = rule(run([ch("A", "m7"), ch("B", "m7b5"), ch("E", "7"), ch("A", "m7")], [4, 4, 4, 4], null, Am), "insertIIV");
    expect(v ? syms(v.chords) : "").not.toContain("C♯m7");
    expect(v ? syms(v.chords) : "").not.toMatch(/F♯7/);
  });

  it("Coltrane übernimmt eine veränderte Dominante unverändert", () => {
    const g7b9 = makeChord("G", "7", { extensions: ["b9"] });
    const v = rule(run([ch("D", "m7"), g7b9, ch("C", "maj7")], [4, 4, 4]), "coltrane")!;
    const i = v.chords.findIndex((c) => c.root === "G");
    expect(chordSymbol(v.chords[i])).toBe(chordSymbol(g7b9));
    expect(v.changed[i]).toBe(false);
  });

  it("Coltrane-Grenzen: ii–V–I ab 14 Schlägen mit ii, V–I ab 12", () => {
    const at13 = rule(run(II_V_I, [4, 4, 5]), "coltrane")!;
    expect(syms(at13.chords)).toBe("E♭7 A♭maj7 B7 Emaj7 G7 Cmaj7");
    expect(at13.beats).toEqual([2, 2, 2, 2, 2, 3]);
    const at14 = rule(run(II_V_I, [4, 4, 6]), "coltrane")!;
    expect(syms(at14.chords)).toBe("Dm7 E♭7 A♭maj7 B7 Emaj7 G7 Cmaj7");
    expect(at14.beats).toEqual([2, 2, 2, 2, 2, 2, 2]);
    expect(rule(run([ch("G", "7"), ch("C", "maj7")], [4, 7]), "coltrane")).toBeUndefined();
    const at12 = rule(run([ch("G", "7"), ch("C", "maj7")], [4, 8]), "coltrane")!;
    expect(syms(at12.chords)).toBe("E♭7 A♭maj7 B7 Emaj7 G7 Cmaj7");
    expect(sum(at12.beats)).toBe(12);
  });

  it("insertIIV mit ungerader Länge: 3 Schläge → 2 + 1", () => {
    const v = rule(run([ch("G", "7")], [3], ch("C", "maj7")), "insertIIV")!;
    expect(syms(v.chords)).toBe("Dm7 G7");
    expect(v.beats).toEqual([2, 1]);
    const d = rule(run([ch("D", "m7")], [3], ch("C", "maj7")), "insertIIV")!;
    expect(d.beats).toEqual([2, 1]);
    // ii–V braucht 2 Schläge Rest: 3 Schläge reichen nicht, 5 schon (3 + 1 + 1)
    expect(rule(run([ch("C", "maj7")], [3], ch("F", "maj7")), "insertIIV")).toBeUndefined();
    expect(rule(run([ch("C", "maj7")], [5], ch("F", "maj7")), "insertIIV")!.beats).toEqual([3, 1, 1]);
  });
});

describe("reharmonize – Tonart je Akkord (Tonartwechsel im Bereich)", () => {
  const G: Key = { tonic: "G", scale: "major" };

  it("Modal Interchange deutet jeden Akkord in seiner Tonart", () => {
    const chords = [ch("F", "maj7"), ch("C", "maj7")];
    // eine Tonart (C): nur F ist IV; mit Wechsel nach G ist auch C die IV
    expect(syms(rule(run(chords, [4, 4]), "modalInterchange")!.chords)).toBe("Fm7 Cmaj7");
    const v = rule(reharmonize({ chords, beats: [4, 4], next: null, keys: [C, G] }, C), "modalInterchange")!;
    expect(syms(v.chords)).toBe("Fm7 Cm7");
    expect(v.reasons.map((r) => (r.kind === "borrowed" ? r.tonic : ""))).toEqual(["C", "G"]);
  });

  it("ii–V wird in der Tonart des Akkords geschrieben, an dessen Stelle es steht", () => {
    const Fs: Key = { tonic: "F#", scale: "major" };
    const chords = [ch("F#", "maj7"), ch("A#", "m7")];
    // E♯ ist leitereigen in F♯-Dur, in C-Dur wird daraus F
    expect(syms(rule(reharmonize({ chords, beats: [4, 4], next: null }, C), "insertIIV")!.chords)).toBe("F♯maj7 Cm7♭5 F7 A♯m7");
    const keyed = rule(reharmonize({ chords, beats: [4, 4], next: null, keys: [Fs, C] }, C), "insertIIV")!;
    expect(syms(keyed.chords)).toBe("F♯maj7 Cm7♭5 E♯7 A♯m7");
  });

  it("gleiche Tonart je Akkord ergibt dasselbe wie ohne keys; fehlende Einträge → key", () => {
    for (const [chords, beats, next] of [
      [II_V_I, [4, 4, 4], null],
      [[ch("C", "maj7"), ch("F", "maj7")], [4, 4], ch("G", "7")],
      [[ch("A", "7"), ch("D", "m7"), ch("G", "7")], [2, 2, 4], ch("C", "maj7")],
    ] as [Chord[], number[], Chord | null][]) {
      const plain = run(chords, beats, next);
      expect(reharmonize({ chords, beats, next, keys: chords.map(() => C) }, C)).toEqual(plain);
      expect(reharmonize({ chords, beats, next, keys: [] }, C)).toEqual(plain);
    }
  });
});

describe("Annäherungsakkord in der Zählzeit der Taktart", () => {
  it("Länge je Akkord aus `approach` (6/8: punktierte Viertel), sonst ein Schlag", () => {
    const input = { chords: [ch("D", "m7"), ch("G", "7")], beats: [3, 3], next: ch("C", "maj7"), approach: [1.5, 1.5] };
    const v = rule(reharmonize(input, C), "chromaticApproach")!;
    expect(syms(v.chords)).toBe("Dm7 A♭7 G7 D♭7");
    expect(v.beats).toEqual([1.5, 1.5, 1.5, 1.5]);
    expect(sum(v.beats)).toBe(6);
  });
  it("zu kurzer Akkord (unter zwei Zählzeiten) bleibt; ohne Angabe ein Schlag", () => {
    const short = { chords: [ch("D", "m7")], beats: [2.5], next: ch("C", "maj7"), approach: [1.5] };
    expect(rule(reharmonize(short, C), "chromaticApproach")).toBeUndefined();
    const plain = { chords: [ch("D", "m7")], beats: [3.5], next: ch("C", "maj7") };
    expect(rule(reharmonize(plain, C), "chromaticApproach")!.beats).toEqual([2.5, 1]);
  });
});
