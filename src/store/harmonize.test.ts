import { describe, expect, it } from "vitest";
import { barBeats, type Meter } from "../meter";
import {
  MIN_DIFFERENT, analyze, sameShare, chordIntervals, chordKey, chroma, chordSymbol, detectKey, harmonyVocabulary, melodyFitsOver, semitones, HARMONY_VARIANTS, VARIANT_RULES, makeChord, minHarmonyChords, QUALITIES, voiceChord, type HarmonizedChord,
  type HarmonyVariant, type Key, type Quality,
} from "../theory";
import { HARMONIZE_INTERNALS } from "../theory/harmonize";
import { MELODY_FLOOR, shapesOf } from "../theory/leadCandidates";
import { STYLE_RULES } from "../theory/leadStyles";
import { MAX_OCTAVE, MIN_OCTAVE } from "../theory/chords";
import { TEST_MELODIES, parseMelody, type TestMelody } from "../testing/melodies";
import { alternativesAt, harmonizeItems, harmonizeWithin, harmonyUnits, melodyLimits, type HarmonyRhythm } from "./harmonize";
import { absoluteNotes, distributeNotes, soundingMelody } from "./melody";
import { accentIn, melodyFrictions } from "./melodyFit";
import { barMap, startBeats, type TimelineItem } from "./progression";

const FOUR: Meter = { num: 4, den: 4 };

function ncItems(m: Pick<TestMelody, "text" | "meter">): TimelineItem[] {
  const notes = parseMelody(m.text, m.meter);
  const bar = barBeats(m.meter);
  const total = notes.reduce((e, n) => Math.max(e, n.start + n.beats), 0);
  const base: TimelineItem[] = Array.from({ length: Math.ceil(total / bar - 1e-9) }, (_, i) => ({ id: `nc${i}`, chord: null, beats: bar }));
  return distributeNotes(base, notes);
}

function run(m: TestMelody, variant: HarmonyVariant, rhythm: HarmonyRhythm, avoid: HarmonizedChord[][] = [], seed = 0) {
  const items = ncItems(m);
  return harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant, rhythm, style: "jazzPop", avoid, seed });
}

const symbols = (cs: readonly HarmonizedChord[]) => cs.map((c) => chordSymbol(c.chord));
const melody = (id: string) => TEST_MELODIES.find((m) => m.id === id)!;

describe("Raster der Akkordwechsel (harmonyUnits)", () => {
  const items: TimelineItem[] = [
    { id: "a", chord: null, beats: 4 }, { id: "b", chord: null, beats: 4, meter: { num: 6, den: 8 } }, { id: "c", chord: null, beats: 3 },
  ];
  const bars = barMap(items, FOUR);
  const key: Key = { tonic: "C", scale: "major" };
  const at = (r: HarmonyRhythm) => harmonyUnits(bars, 0, 11, r, () => key).map((u) => [u.start, u.beats, u.boundary]);

  it("je Takt nach der Takt-Abbildung (verkürzter Takt vor dem Taktartwechsel)", () => {
    expect(at("bar")).toEqual([[0, 4, 3], [4, 3, 3], [7, 3, 3], [10, 1, 3]]);
  });
  it("½ Takt nach splitBar (4/4 → 2 + 2, 6/8 → 1½ + 1½)", () => {
    expect(at("half")).toEqual([[0, 2, 3], [2, 2, 2], [4, 1.5, 3], [5.5, 1.5, 2], [7, 1.5, 3], [8.5, 1.5, 2], [10, 1, 3]]);
  });
  it("je Zählzeit (Viertel bzw. Gruppen); frei = Zählzeiten mit Grenzstärke", () => {
    expect(at("pulse").map((u) => u[0])).toEqual([0, 1, 2, 3, 4, 5.5, 7, 8.5, 10]);
    expect(at("free").map((u) => u[2])).toEqual([3, 1, 2, 1, 3, 2, 3, 2, 3]);
  });
  it("Tonartwechsel teilen das Raster", () => {
    const units = harmonyUnits(barMap(items, FOUR), 0, 8, "bar", (b) => (b >= 2 ? { tonic: "G", scale: "major" } : key), [2]);
    expect(units.map((u) => [u.start, u.key.tonic])).toEqual([[0, "C"], [2, "G"], [4, "G"], [7, "G"]]);
  });
});

describe("frei: Wechsel bleiben an ihrer Stelle", () => {
  const C: Key = { tonic: "C", scale: "major" };
  const show = (items: TimelineItem[]) =>
    items.map((i) => `${i.beats}${i.meter ? `[${i.meter.num}/${i.meter.den}]` : ""}${i.key ? `[${i.key.tonic}]` : ""}`);

  it("Taktartwechsel nach verkürztem Takt: kein Akkord reicht darüber (die Takt-Abbildung bleibt)", () => {
    // 9/8, ein verkürzter Takt (2½ Viertel), dann 6/8; ein Ton über beide Takte – „frei“ fasste sie zusammen, der
    // Wechsel wanderte an den Anfang und die Takt-Abbildung änderte sich
    const NINE: Meter = { num: 9, den: 8 };
    const items = distributeNotes(
      [{ id: "a", chord: null, beats: 2.5 }, { id: "b", chord: null, beats: 3, meter: { num: 6, den: 8 } }] as TimelineItem[],
      [{ start: 0, beats: 5.5, pitch: 67, velocity: 90 }],
    );
    const bars = (x: TimelineItem[]) => barMap(x, NINE).map((b) => `${b.start}:${b.length}:${b.meter.num}/${b.meter.den}`);
    for (const variant of HARMONY_VARIANTS) {
      const r = harmonizeItems(items, NINE, C, 0, 1, { variant, rhythm: "free", style: "jazzPop" });
      expect(bars(r.items), `${variant}: ${show(r.items)}`).toEqual(bars(items));
    }
  });

  it("Tonartwechsel: der Wechsel bleibt am Taktanfang 2", () => {
    const items = distributeNotes(
      [{ id: "a", chord: null, beats: 4 }, { id: "b", chord: null, beats: 4, key: { tonic: "G", scale: "major" } }],
      [{ start: 0, beats: 4, pitch: 67, velocity: 90 }, { start: 4, beats: 4, pitch: 67, velocity: 90 }],
    );
    const r = harmonizeItems(items, FOUR, C, 0, 1, { variant: "plain", rhythm: "free", style: "jazzPop" });
    const i = startBeats(r.items).indexOf(4);
    expect(i, show(r.items).join(" ")).toBeGreaterThan(0);
    expect(r.items[i].key).toEqual({ tonic: "G", scale: "major" });
  });
});

describe("Grenze der Elemente", () => {
  const C: Key = { tonic: "C", scale: "major" };
  const long = (bars: number) =>
    distributeNotes(Array.from({ length: bars }, (_, i): TimelineItem => ({ id: `${i}`, chord: null, beats: 4 })),
      Array.from({ length: bars }, (_, i) => ({ start: 4 * i, beats: 4, pitch: 67, velocity: 90 })));

  it("Mindestzahl der Akkorde: fest je Abschnitt, frei höchstens zwei Takte je Akkord und nie über harte Grenzen", () => {
    const items = long(5);
    const bars = barMap(items, FOUR);
    expect(minHarmonyChords(harmonyUnits(bars, 0, 20, "pulse", () => C), false)).toBe(20);
    expect(minHarmonyChords(harmonyUnits(bars, 0, 20, "free", () => C), true)).toBe(3);
    expect(minHarmonyChords(harmonyUnits(bars, 0, 20, "free", () => C, [4]), true)).toBe(3);
    expect(minHarmonyChords(harmonyUnits(bars, 0, 20, "free", () => C, [8]), true)).toBe(3);
    expect(minHarmonyChords(harmonyUnits(bars, 0, 20, "free", () => C, [2, 10]), true)).toBe(5);
  });

  it("über 512 Elemente: null schon vor der Suche (je Zählzeit), „frei“ passt", () => {
    const items = long(200);
    expect(harmonizeWithin(items, FOUR, C, 0, 199, { variant: "plain", rhythm: "pulse", style: null }, 512)).toBeNull();
    expect(harmonizeWithin(items, FOUR, C, 0, 199, { variant: "plain", rhythm: "bar", style: null }, 512)?.items.length).toBe(200);
    expect(harmonizeWithin(items, FOUR, C, 0, 199, { variant: "plain", rhythm: "free", style: null }, 512)).not.toBeNull();
  });
});

describe("Lehrbuch: Schlicht je Takt", () => {
  it("„Alle meine Entchen“: C | C | F | C | F | C | F | C | G | C", () => {
    expect(symbols(run(melody("01-entchen"), "plain", "bar").chords)).toEqual(["C", "C", "F", "C", "F", "C", "F", "C", "G", "C"]);
  });
  it("„Ode an die Freude“: nur Tonika, Dominante, Subdominante; Anfang und Schluss D", () => {
    const s = symbols(run(melody("02-ode"), "plain", "bar").chords);
    expect(new Set(s)).toEqual(new Set(["D", "A", "G"]));
    expect([s[0], s[s.length - 1]]).toEqual(["D", "D"]);
  });
  it("„Bruder Jakob“ bleibt auf der Tonika (der Kanon klingt über einem Akkord)", () => {
    expect(new Set(symbols(run(melody("05-jakob"), "plain", "bar").chords))).toEqual(new Set(["G"]));
  });
});

describe("alle Test-Melodien × fünf Stufen × je Takt/frei", () => {
  for (const m of TEST_MELODIES) {
    for (const rhythm of ["bar", "free"] as HarmonyRhythm[]) {
      it(`${m.id} (${rhythm})`, () => {
        const done: HarmonizedChord[][] = [];
        const bar = barBeats(m.meter);
        for (const variant of HARMONY_VARIANTS) {
          const r = run(m, variant, rhythm, done);
          // kein eindeutig falscher Akkord
          expect(melodyFrictions(r.items, m.meter, m.key).byItem.flat(), `${variant}: ${symbols(r.chords)}`).toEqual([]);
          // Anfang und Schluss auf der Tonika, Schluss ohne sus und Dominantseptime
          const first = r.chords[0].chord;
          const last = r.chords[r.chords.length - 1].chord;
          expect(chroma(first.root), `${variant} Anfang ${chordSymbol(first)}`).toBe(chroma(m.key.tonic));
          expect(r.chords[r.chords.length - 1].reason.cadence, `${variant} Schluss ${chordSymbol(last)}`).toBe(true);
          // lückenlos über die Melodie, Längen im Raster
          expect(r.chords.reduce((s, c) => s + c.beats, 0)).toBeCloseTo(r.items.reduce((s, i) => s + i.beats, 0));
          if (rhythm === "free") for (const c of r.chords) expect(c.beats).toBeLessThanOrEqual(2 * bar + 1e-9);
          // die Melodie bleibt unverändert
          expect(absoluteNotes(r.items)).toEqual(parseMelody(m.text, m.meter));
          // verschieden von den vorigen Stufen
          for (const d of done) expect(symbols(r.chords).join(" "), variant).not.toBe(symbols(d).join(" "));
          done.push(r.chords);
        }
      });
    }
  }
});

describe("Nicht-Akkordton am Akkordanfang", () => {
  it("kein Durchgang im Halbton gegen einen Akkordton, mit dem ein Akkord einsetzt (je Takt, ½ Takt, je Zählzeit, frei)", () => {
    const hits: string[] = [];
    for (const rhythm of ["bar", "half", "pulse", "free"] as HarmonyRhythm[]) {
      for (const m of TEST_MELODIES) {
        const done: HarmonizedChord[][] = [];
        for (const variant of HARMONY_VARIANTS) {
          const r = run(m, variant, rhythm, done);
          done.push(r.chords);
          const starts = startBeats(r.items);
          const spans = r.items.map((it, i) => ({ start: starts[i], beats: it.beats, chord: it.chord, key: m.key }));
          for (const f of melodyFitsOver(soundingMelody(r.items), spans, accentIn(barMap(r.items, m.meter)))) {
            // auch über den Akkordwechsel gehaltene Töne („je Zählzeit“ unter langen Tönen)
            if (f.kind !== "passing" || Math.abs(f.start - spans[f.span].start) > 1e-9) continue;
            const ch = spans[f.span].chord!;
            const pcs = chordIntervals(ch).map((iv) => (chroma(ch.root) + semitones(iv)) % 12);
            const p = f.pitch % 12;
            if (pcs.includes((p + 1) % 12) || pcs.includes((p + 11) % 12)) hits.push(`${m.id} ${variant} ${rhythm}: ${f.pitch} über ${chordSymbol(ch)} @${f.start}`);
          }
        }
      }
    }
    // gemessen 2026-10-29: solange ein über den Akkordwechsel gehaltener Halbton nicht wie eine Reibung kostete, rieben
    // bei „je Zählzeit“ 17 (Schlicht) bzw. 27 (Überraschend) von 346, fast alle über den Akkordwechsel gehaltene Töne;
    // übrig eine kurze chromatische Durchgangsnote auf leichter Zählzeit (G♯5 über C im Lauf A–G♯–F der „Jazzlinie“,
    // Schlicht: E bzw. B° kosteten dort im Übergang mehr als die Reibung)
    expect(hits).toEqual(["08-jazzlinie plain pulse: 80 über C @21"]);
  }, 60_000);
});

describe("Anzeige = Folge", () => {
  it("die angezeigten Akkorde stehen genau so in der Folge, auch wenn Optionen über der Melodie entfallen", () => {
    let stripped = 0;
    for (const m of TEST_MELODIES) {
      for (const shift of [0, -5, -12]) {
        const notes = parseMelody(m.text, m.meter).map((n) => ({ ...n, pitch: n.pitch + shift }));
        const items = distributeNotes(ncItems(m).map((i) => ({ ...i, melody: undefined })), notes);
        for (const rhythm of ["bar", "free"] as HarmonyRhythm[]) {
          const r = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant: "jazz", rhythm, style: "jazzPop" });
          expect(r.items.slice(r.from, r.to + 1).map((i) => chordKey(i.chord!)), `${m.id} ${shift} ${rhythm}`).toEqual(r.chords.map((h) => chordKey(h.chord)));
          stripped += r.chords.filter((h) => !h.chord.extensions.length && !h.reason.options.length).length;
        }
      }
    }
    expect(stripped).toBeGreaterThan(0);
  }, 60_000);
});

describe("Schluss vor leeren N.C.-Plätzen", () => {
  it("folgen nur N.C. ohne Melodie, endet der Bereich auf der Tonika", () => {
    const m = melody("01-entchen");
    const items = [...ncItems(m), { id: "x", chord: null, beats: 4 }, { id: "y", chord: null, beats: 4 }];
    for (const variant of HARMONY_VARIANTS) {
      const r = harmonizeItems(items, m.meter, m.key, 0, 9, { variant, rhythm: "bar", style: "jazzPop" });
      expect(r.chords.at(-1)!.reason.cadence, `${variant}: ${symbols(r.chords)}`).toBe(true);
    }
  });
});

describe("Charakter der Stufen", () => {
  const all = (variant: HarmonyVariant) =>
    TEST_MELODIES.flatMap((m) => run(m, variant, "bar").chords.map((c) => ({ c: c.chord, key: m.key })));

  it("Schlicht: nur leitereigene Dreiklänge (Moll mit V aus harmonisch Moll)", () => {
    for (const { c, key } of all("plain")) {
      expect(QUALITIES[c.quality].isTriad, chordSymbol(c)).toBe(true);
      expect(analyze(c, key).category, chordSymbol(c)).toBe("diatonic");
    }
  });
  it("Rockig: keine Septakkorde, Rock-Entlehnungen kommen vor", () => {
    const chords = all("rock");
    for (const { c } of chords) expect(QUALITIES[c.quality].isTriad, chordSymbol(c)).toBe(true);
    expect(chords.some(({ c, key }) => ["♭VII", "♭VI", "♭III"].includes(analyze(c, key).roman) || /sus/.test(c.quality))).toBe(true);
  });
  it("Jazzig: Sept- bzw. Sextakkorde", () => {
    for (const { c } of all("jazz")) expect(QUALITIES[c.quality].isTriad, chordSymbol(c)).toBe(false);
  });
  it("Überraschend: entfernte Akkorde kommen vor", () => {
    expect(all("surprise").some(({ c, key }) => analyze(c, key).category !== "diatonic")).toBe(true);
  });
});

describe("Vorrat und Wendungen", () => {
  const Am: Key = { tonic: "A", scale: "minor" };
  const C: Key = { tonic: "C", scale: "major" };
  const harmonizeText = (text: string, key: Key, variant: HarmonyVariant) => {
    const notes = parseMelody(text, FOUR);
    const items = distributeNotes(Array.from({ length: 3 }, (_, i): TimelineItem => ({ id: `${i}`, chord: null, beats: 4 })), notes);
    return symbols(harmonizeItems(items, FOUR, key, 0, 2, { variant, rhythm: "bar", style: "jazzPop" }).chords);
  };

  it("unaufgelöst kostet nur die Dominantseptime: Rock-IV → i und III → I günstig, V7/vi → I teuer", () => {
    const { transition, contextCand } = HARMONIZE_INTERNALS;
    const t = (variant: HarmonyVariant, key: Key, a: [string, Quality], b: [string, Quality]) =>
      transition(contextCand({ chord: makeChord(...a), key }), contextCand({ chord: makeChord(...b), key }), VARIANT_RULES[variant]);
    expect(t("rock", Am, ["D", "maj"], ["A", "m"])).toBeLessThan(1);
    expect(t("surprise", C, ["E", "maj"], ["C", "maj"])).toBeLessThan(1);
    expect(t("color", C, ["E", "7"], ["C", "maj"])).toBeGreaterThan(2);
  });
  it("Rockig in Moll: i–IV–i", () => {
    expect(harmonizeText("a4:1 c5:1 e5:2 | f#5:2 a5:1 d5:1 | a4:1 c5:1 e5:2", Am, "rock")).toEqual(["Am", "D", "Am"]);
  });
  it("Überraschend in Dur: I–III–I (chromatische Mediante)", () => {
    expect(harmonizeText("c5:1 e5:1 g5:2 | g#5:2 b5:1 e5:1 | c5:1 e5:1 g5:2", C, "surprise")).toEqual(["C", "E", "C"]);
  });
  it("Rockig in Moll hat sus-Akkorde auf der Tonika; Überraschend in Moll die Medianten mit gemeinsamem Ton", () => {
    const rock = harmonyVocabulary("rock", Am).map((c) => chordSymbol(c.chord));
    expect(rock).toEqual(expect.arrayContaining(["Asus2", "Asus4"]));
    const surprise = harmonyVocabulary("surprise", Am).map((c) => chordSymbol(c.chord));
    expect(surprise).toEqual(expect.arrayContaining(["F♯m", "C♯m", "Fm"]));
  });
  it("Schluss auf der Tonika: Schlicht, Farbig, Jazzig teurer abseits der Tonika als Rockig, Überraschend", () => {
    for (const v of ["plain", "color", "jazz"] as const) expect(VARIANT_RULES[v].endOffTonic).toBe(6);
    for (const v of ["rock", "surprise"] as const) expect(VARIANT_RULES[v].endOffTonic).toBe(4);
  });
});

describe("Alternativen: einheitliche Bewertung", () => {
  it("je Akkord die Stufe mit der geringsten Vorliebe", () => {
    const m = melody("01-entchen");
    const items = run(m, "plain", "bar").items;
    const prior = (variant: HarmonyVariant, id: string) => harmonyVocabulary(variant, m.key).find((c) => c.id === id)?.prior ?? Infinity;
    for (const i of [1, 3, 8]) {
      const alts = alternativesAt(items, m.meter, m.key, i, 12);
      expect(alts.length).toBeGreaterThan(3);
      for (const a of alts) {
        const id = chordKey({ ...a.chord, extensions: a.chord.extensions.filter((e) => !a.reason.options.includes(e)) });
        const least = Math.min(...HARMONY_VARIANTS.map((v) => prior(v, id)));
        expect(prior(a.variant, id), `${chordSymbol(a.chord)} ${a.variant}`).toBe(least);
      }
    }
  });
});

describe("Stufen hörbar verschieden", () => {
  it("jede Stufe unterscheidet sich von den vorigen in mindestens MIN_DIFFERENT der Dauer (ohne Anfang und Schluss)", () => {
    for (const m of TEST_MELODIES) {
      for (const rhythm of ["bar", "half", "free"] as HarmonyRhythm[]) {
        const done: HarmonizedChord[][] = [];
        for (const variant of HARMONY_VARIANTS) {
          const r = run(m, variant, rhythm, done);
          const inner = r.chords.slice(1, -1);
          for (const d of done) expect(1 - sameShare(inner, d), `${m.id} ${rhythm} ${variant}`).toBeGreaterThanOrEqual(MIN_DIFFERENT - 1e-9);
          done.push(r.chords);
        }
      }
    }
  }, 60_000);
});

describe("Neu würfeln und Abstand", () => {
  it("Seed ≠ 0 ergibt eine andere, reproduzierbare Lösung derselben Stufe", () => {
    const m = melody("01-entchen");
    const a = run(m, "color", "bar");
    const b = run(m, "color", "bar", [a.chords], 1);
    const c = run(m, "color", "bar", [a.chords], 1);
    expect(symbols(b.chords)).not.toEqual(symbols(a.chords));
    expect(symbols(c.chords)).toEqual(symbols(b.chords));
  });
});

describe("Stimmführung unter der Melodie", () => {
  it("der Spitzenton liegt unter dem tiefsten Melodieton des Akkords (alle Test-Melodien, alle Stufen)", () => {
    let total = 0;
    let over = 0;
    for (const m of TEST_MELODIES) {
      for (const variant of HARMONY_VARIANTS) {
        const r = run(m, variant, "bar");
        const limits = melodyLimits(r.items);
        r.items.forEach((it, i) => {
          if (!it.chord || limits[i]?.ceiling === undefined) return;
          total++;
          const notes = voiceChord(it.chord);
          if (notes[notes.length - 1] >= limits[i]!.ceiling!) over++;
        });
      }
    }
    // Ausnahmen nur, wo keine Lage über C3 darunter passt (tiefe Melodie, z. B. „Ode an die Freude“ um D4)
    expect(over / total).toBeLessThan(0.05);
  });

  it("Spitzenton einen Halbton unter der Melodie nur ohne andere Lage darunter", () => {
    // „Bruder Jakob“ Jazzig je Takt: Gmaj7 lag G1 G3 B3 D4 F♯4 unter G4 (kleine Sekunde oben)
    const jakob = melody("05-jakob");
    const j = run(jakob, "jazz", "bar");
    const jl = melodyLimits(j.items);
    const g = voiceChord(j.items[0].chord!);
    expect(g[g.length - 1]).not.toBe(jl[0]!.ceiling! - 1);
    let avoidable = 0;
    let semi = 0;
    for (const style of ["jazzPop", "classical"] as const) {
      for (const m of TEST_MELODIES) {
        const items = ncItems(m);
        for (const variant of HARMONY_VARIANTS) {
          for (const rhythm of ["bar", "half", "free"] as HarmonyRhythm[]) {
            const r = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant, rhythm, style });
            const limits = melodyLimits(r.items);
            r.items.forEach((it, i) => {
              const ceiling = limits[i]?.ceiling;
              if (!it.chord || ceiling === undefined) return;
              const v = voiceChord(it.chord);
              if (v[v.length - 1] !== ceiling - 1) return;
              semi++;
              // gäbe es eine Lage (Anordnung × Oktave) unter der Melodie ab MELODY_FLOOR ohne diesen Abstand?
              const root = chroma(it.chord.root);
              const other = shapesOf(it.chord, STYLE_RULES[style]).some((sh) => {
                for (let o = MIN_OCTAVE; o <= MAX_OCTAVE; o++) {
                  const up = sh.offsets.map((x) => 12 * (o + 1) + root + x);
                  const top = up[up.length - 1];
                  if (top < ceiling - 1 && up[0] >= MELODY_FLOOR) return true;
                }
                return false;
              });
              if (other) avoidable++;
            });
          }
        }
      }
    }
    // gemessen 2026-10-29: vorher 216 vermeidbare von 230 (Zuschlag MELODY_SEMITONE), jetzt 0 von 14
    expect(avoidable).toBe(0);
    expect(semi).toBeLessThan(30);
  }, 120_000);

  it("Lage stabil: wenige Sprünge der Oberstimme und des Basses", () => {
    for (const style of ["jazzPop", "classical"] as const) {
      let n = 0;
      let leaps = 0;
      let bassLeaps = 0;
      for (const m of TEST_MELODIES) {
        const items = ncItems(m);
        for (const variant of HARMONY_VARIANTS) {
          for (const rhythm of ["bar", "free"] as HarmonyRhythm[]) {
            const r = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant, rhythm, style });
            const v = r.items.map((i) => voiceChord(i.chord!));
            for (let i = 1; i < v.length; i++) {
              n++;
              if (Math.abs(v[i].at(-1)! - v[i - 1].at(-1)!) > 7) leaps++;
              if (Math.abs(v[i][0] - v[i - 1][0]) > 12) bassLeaps++;
            }
          }
        }
      }
      // gemessen 2026-10-29: Jazz/Pop 12, Klassisch 15 von 810 Übergängen (Sprünge nur, wo die Melodie den Akkord unter
      // den Bereich des Stils drückt und er danach zurückkehrt); Bass-Sprünge über die Oktave: Klassisch 8 – einer bei
      // A♭maj7 → A in „Überraschend“ (der Bass liegt eine Oktave unter der tiefsten Oberstimme G3), die übrigen, weil
      // der Spitzenton einen Halbton unter der Melodie nur ohne andere Lage vorkommt: Klassisch + Jazzig setzt Fmaj7
      // unter F4 ohne E4 oben als E3 F3 A3 C4 über F1 (Bass eine Oktave unter E3), danach G2; Jazz/Pop 0
      expect(leaps / n, style).toBeLessThan(0.03);
      expect(bassLeaps, style).toBeLessThanOrEqual(style === "classical" ? 8 : 0);
    }
  }, 60_000);

  it("Melodie als Spitzenton: Akkordton der Melodie oben (genau die Tonhöhe)", () => {
    const m = melody("01-entchen");
    const items = ncItems(m);
    const r = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant: "plain", rhythm: "bar", style: "jazzPop", melodyAsTop: true });
    const notes = soundingMelody(r.items);
    const starts = startBeats(r.items);
    let hits = 0;
    r.items.forEach((it, i) => {
      const first = notes.find((n) => n.start + n.beats > starts[i] && n.start < starts[i] + it.beats)!;
      const lim = melodyLimits(r.items, true)[i];
      if (lim?.top !== undefined) {
        expect(voiceChord(it.chord!).at(-1)).toBe(first.pitch);
        hits++;
      }
    });
    expect(hits).toBeGreaterThan(5);
  });
});

describe("Bereich und Fixpunkte", () => {
  it("festgenagelte Akkorde bleiben (Schalter an) bzw. werden ersetzt (aus)", () => {
    const m = melody("01-entchen");
    const items = ncItems(m);
    const pinned = makeChord("A", "m", { split: true, pinned: true });
    items[4] = { ...items[4], chord: pinned };
    const keep = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant: "plain", rhythm: "bar", style: "jazzPop" });
    expect(keep.items[4].chord).toEqual(pinned);
    const all = harmonizeItems(items, m.meter, m.key, 0, items.length - 1, { variant: "plain", rhythm: "bar", style: "jazzPop", keepPinned: false });
    expect(chordKey(all.items[4].chord!)).toBe("F|maj||");
  });

  it("Teilbereich: Akkorde davor und danach bleiben, Übergang zählt", () => {
    const m = melody("01-entchen");
    const first = run(m, "plain", "bar").items;
    const r = harmonizeItems(first, m.meter, m.key, 2, 5, { variant: "jazz", rhythm: "bar", style: "jazzPop" });
    expect(r.items.slice(0, 2).map((i) => i.chord)).toEqual(first.slice(0, 2).map((i) => i.chord));
    expect(r.items.slice(6).map((i) => i.chord && chordKey(i.chord))).toEqual(first.slice(6).map((i) => i.chord && chordKey(i.chord)));
    expect(r.from).toBe(2);
    expect(r.to).toBe(5);
  });

  it("Erkennung + Harmonisierung in fremder Tonart (transponiert nach E♭-Dur)", () => {
    const m = melody("01-entchen");
    const notes = parseMelody(m.text, m.meter).map((n) => ({ ...n, pitch: n.pitch + 3 }));
    const items = distributeNotes(ncItems(m).map((i) => ({ ...i, melody: undefined })), notes);
    const acc = accentIn(barMap(items, FOUR));
    const key = detectKey(notes.map((n) => ({ pitch: n.pitch, beats: n.beats, accent: acc(n.start).accent }))).ranking[0].key;
    expect(key).toEqual({ tonic: "Eb", scale: "major" });
    const r = harmonizeItems(items, FOUR, key, 0, items.length - 1, { variant: "plain", rhythm: "bar", style: "jazzPop" });
    expect(symbols(r.chords)).toEqual(["E♭", "E♭", "A♭", "E♭", "A♭", "E♭", "A♭", "E♭", "B♭", "E♭"]);
  });
});
