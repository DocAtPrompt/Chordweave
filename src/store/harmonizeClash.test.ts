// Querstände und kleine Nonen eines Durchgangs sowie alterierte Spannungen (außer in Jazzig) kosten in der
// Harmonisierung wie eine Reibung (bewusst so: kein eindeutig falscher Akkord in allen Stufen). Die Markierung der
// Reibungen (`melodyNoteFit`) bleibt unverändert.
import { describe, expect, it } from "vitest";
import {
  analyze, chordIntervals, harmonyAlternatives, chordNoteNames, chroma, hasMajorThird, makeChord, melodyFitsOver, scaleNotes, semitones, slotSymbol, transpose, type Chord,
  type Key, type MelodyFitAt,
} from "../theory";
import { HARMONIZE_INTERNALS } from "../theory/harmonize";
import { VARIANT_RULES, type HarmonyVariant } from "../theory/harmonyVariants";
import { barBeats, type Meter } from "../meter";
import { ProjectStore, defaultProjectData, type HarmonizePlan } from "./project.svelte";
import { distributeNotes, type AbsNote } from "./melody";
import { accentIn } from "./melodyFit";
import { barMap, type TimelineItem } from "./progression";
import type { HarmonyRhythm } from "./harmonize";
import { TEST_MELODIES, parseMelody, type TestMelody } from "../testing/melodies";

const { fitCost } = HARMONIZE_INTERNALS;
const Am: Key = { tonic: "A", scale: "minor" };
const RHYTHMS: HarmonyRhythm[] = ["bar", "half", "free"];
const pcOf = (n: number) => ((n % 12) + 12) % 12;

function projectOf(m: TestMelody): { p: ProjectStore; notes: AbsNote[] } {
  const notes = parseMelody(m.text, m.meter);
  const bar = barBeats(m.meter);
  const n = Math.ceil(notes.reduce((e, x) => Math.max(e, x.start + x.beats), 0) / bar - 1e-9);
  const items = distributeNotes(Array.from({ length: n }, (_, i): TimelineItem => ({ id: `nc${i}`, chord: null, beats: bar })), notes);
  return { p: new ProjectStore({ ...defaultProjectData(), key: m.key as Key, meter: m.meter, items }), notes };
}

function pcsOf(chord: Chord): number[] {
  const root = chroma(chord.root);
  const out = chordIntervals(chord).map((iv) => pcOf(root + semitones(iv)));
  if (chord.bass) out.push(chroma(chord.bass));
  return out;
}

/**
 * Querstand (unabhängig von der Engine nachgerechnet): Melodie-Tonklasse pc im Halbton gegen einen Akkordton desselben
 * Stammtons, einer von beiden leiterfremd. Stammton der Melodie: leitereigen nach der Tonleiter, leiterfremd nach der
 * Tonart-Regel (Dur ♯1 ♭3 ♯4 ♭6 ♭7, Moll ♭2 ♯3 ♯4 ♯6 ♯7) – hier über die Schreibweise mit `transpose` bestimmt.
 */
function crossRelation(pc: number, chord: Chord, key: Key): boolean {
  const letters = new Map(scaleNotes(key).map((n) => [chroma(n), n.charAt(0)]));
  const rel = pcOf(pc - chroma(key.tonic));
  const rule = hasMajorThird(key.scale)
    ? { 1: "1A", 3: "3m", 6: "4A", 8: "6m", 10: "7m" } as Record<number, string>
    : { 1: "2m", 4: "3M", 6: "4A", 9: "6M", 11: "7M" } as Record<number, string>;
  const own = letters.get(pc) ?? (rule[rel] ? transpose(key.tonic, rule[rel]).charAt(0) : undefined);
  const names = chordNoteNames(chord);
  if (chord.bass) names.push(chord.bass);
  return names.some((n) => {
    const q = chroma(n);
    if (pcOf(pc - q) !== 1 && pcOf(q - pc) !== 1) return false;
    if (own === undefined) return !letters.has(q);
    return own === n.charAt(0) && (!letters.has(pc) || !letters.has(q));
  });
}

const dominantSeventh = (chord: Chord, key: Key) => ["7", "7#5", "7sus4"].includes(chord.quality) && analyze(chord, key).func === "D";

/**
 * Hörbar falsche Melodietöne einer Harmonisierung (Bewertung wie die Engine, `melodyFitsOver`): ein Durchgang ≥ ½ Beat
 * bzw. auf der schweren Zählzeit, der einen Querstand gegen einen leiterfremden Akkordton bildet (gleicher Stammton) oder
 * eine kleine None über dem Grundton (außer am Dominantseptakkord mit Dominantfunktion); außer in Jazzig eine
 * leiterfremde bzw. im Querstand stehende alterierte Spannung, länger als ½ Beat bzw. betont; ein Ton einen Halbton unter der
 * großen Terz ab ½ Beat bzw. auf der schweren Zählzeit (außer in Jazzig über einem Dominantseptakkord).
 */
function wrongTones(p: ProjectStore, plan: HarmonizePlan, notes: AbsNote[], variant: HarmonyVariant): string[] {
  const beatAt = accentIn(barMap(p.items, p.meter));
  const out: string[] = [];
  for (const c of plan.chords) {
    const fits: MelodyFitAt[] = melodyFitsOver(notes, [{ start: c.start, beats: c.beats, chord: c.chord, key: c.key }], beatAt);
    const root = chroma(c.chord.root);
    for (const f of fits) {
      const pc = pcOf(f.pitch);
      const where = `${slotSymbol(c.chord)} @${c.start} Melodie ${pc} (${f.kind}, ${f.accent}, ${f.beats})`;
      // leiterfremd (Moll samt Leitton) bzw. im Querstand – leitereigene Alterationen (F über E7 in A-Moll) sind erlaubt
      const keyPcs = new Set([...scaleNotes(c.key).map((n) => chroma(n)), ...(hasMajorThird(c.key.scale) ? [] : [pcOf(chroma(c.key.tonic) + 11)])]);
      const weighty = f.beats > 0.5 + 1e-9 || f.accent === "strong" || f.accent === "downbeat" || Math.abs(f.start - c.start) < 1e-9;
      if (f.kind === "tension" && f.altered && variant !== "jazz" && weighty && (!keyPcs.has(pc) || crossRelation(pc, c.chord, c.key))) out.push(`alteriert ${where}`);
      // Halbton unter der großen Terz (♯9 bzw. kleine gegen große Terz), außer in Jazzig über einem Dominantseptakkord
      const majorThird = chordIntervals(c.chord).includes("3M");
      const jazzSeventh = variant === "jazz" && ["7", "7#5"].includes(c.chord.quality);
      if (f.kind !== "chordTone" && majorThird && pcOf(pc - root) === 3 && (f.beats >= 0.5 - 1e-9 || f.accent === "strong") && !jazzSeventh) {
        out.push(`unter der großen Terz ${where}`);
      }
      if (f.kind !== "passing" || (f.beats < 0.5 - 1e-9 && f.accent !== "strong")) continue;
      const minorNinth = pcOf(pc - root) === 1 && !dominantSeventh(c.chord, c.key);
      if (crossRelation(pc, c.chord, c.key) || minorNinth) out.push(`Querstand ${where}`);
    }
  }
  return out;
}

describe("Kosten der Melodie: Querstand eines Durchgangs", () => {
  it("Takt 2 des Pop-Hooks (r C D E G E) in A-Moll: E-Dur kostet mehr als A-Moll (G gegen G♯)", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    const notes = [
      { start: 0.5, beats: 0.5, pitch: 72 }, { start: 1, beats: 0.5, pitch: 74 }, { start: 1.5, beats: 1, pitch: 76 },
      { start: 2.5, beats: 0.5, pitch: 79 }, { start: 3, beats: 1, pitch: 76 },
    ];
    const cost = (chord: Chord) => fitCost(melodyFitsOver(notes, [{ start: 0, beats: 4, chord, key: Am }], beatAt), VARIANT_RULES.plain, 0, chord, Am).cost;
    expect(cost(makeChord("E", "maj"))).toBeGreaterThan(cost(makeChord("A", "m")));
  });

  it("ein kurzer Halbton-Durchgang (unter ½ Beat, leichte Zeit) kostet mindestens wie eine Spannung, nicht wie eine Reibung", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    // C-Dur: E F G auf der 2 als Sechzehntel – F im Halbton über E (leitereigen): Durchgang, mindestens Spannung
    const notes = [{ start: 1, beats: 0.25, pitch: 64 }, { start: 1.25, beats: 0.25, pitch: 65 }, { start: 1.5, beats: 0.5, pitch: 67 }];
    const C = makeChord("C", "maj");
    const key: Key = { tonic: "C", scale: "major" };
    for (const variant of ["plain", "jazz"] as HarmonyVariant[]) {
      const rules = VARIANT_RULES[variant];
      const fits = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: C, key }], beatAt);
      const f = fits.filter((x) => x.pitch === 65);
      expect(f[0].kind).toBe("passing");
      const c = fitCost(f, rules, 0, C, key).cost;
      expect(c).toBeGreaterThanOrEqual(Math.max(rules.fit.tension, rules.fit.passing) * 0.25 - 1e-9);
      expect(c).toBeLessThan(rules.fit.friction * 0.25);
    }
  });

  it("kleine Sekunde zu einem anderen Stammton (A über E-Dur in A-Moll, ½ Beat) ist kein Querstand: wie eine Spannung", () => {
    const meter: Meter = { num: 6, den: 8 };
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 3 }], meter));
    // Greensleeves: B G♯ E A – das A ist Vorausnahme der Tonika
    const notes = [{ start: 0, beats: 1, pitch: 71 }, { start: 1, beats: 0.5, pitch: 68 }, { start: 1.5, beats: 1, pitch: 64 }, { start: 2.5, beats: 0.5, pitch: 69 }];
    const E = makeChord("E", "maj");
    const a = melodyFitsOver(notes, [{ start: 0, beats: 3, chord: E, key: Am }], beatAt).filter((f) => f.pitch === 69);
    expect(a[0].kind).toBe("passing");
    expect(fitCost(a, VARIANT_RULES.plain, 0, E, Am).cost).toBeLessThan(VARIANT_RULES.plain.fit.friction * 0.1);
  });

  it("leiterfremder Leitton gegen den leitereigenen Akkordton desselben Stammtons (G♯ über Em in A-Moll): wie eine Reibung", () => {
    const meter: Meter = { num: 6, den: 8 };
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 3 }], meter));
    const notes = [{ start: 0, beats: 1, pitch: 71 }, { start: 1, beats: 0.5, pitch: 68 }, { start: 1.5, beats: 1.5, pitch: 64 }];
    const Em = makeChord("E", "m");
    const gs = melodyFitsOver(notes, [{ start: 0, beats: 3, chord: Em, key: Am }], beatAt).filter((f) => f.pitch === 68);
    expect(gs[0].kind).toBe("passing");
    expect(fitCost(gs, VARIANT_RULES.rock, 0, Em, Am).cost).toBeGreaterThanOrEqual(VARIANT_RULES.rock.fit.friction * 0.5);
    // G♯ gegen A über Am (anderer Stammton): nur wie eine Spannung
    const A = makeChord("A", "m");
    const gsA = melodyFitsOver(notes, [{ start: 0, beats: 3, chord: A, key: Am }], beatAt).filter((f) => f.pitch === 68);
    expect(fitCost(gsA, VARIANT_RULES.rock, 0, A, Am).cost).toBeLessThan(VARIANT_RULES.rock.fit.friction * 0.1);
  });

  it("kleine None über dem Grundton auf der schweren Zählzeit kostet wie eine Reibung", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    // F♯-Dur in D-Dur unter „F♯ F♯ G A“: G auf der 3 (schwer, betonter Durchgang) = kleine None über F♯
    const notes = [{ start: 0, beats: 1, pitch: 66 }, { start: 1, beats: 1, pitch: 66 }, { start: 2, beats: 1, pitch: 67 }, { start: 3, beats: 1, pitch: 69 }];
    const D: Key = { tonic: "D", scale: "major" };
    const Fs = makeChord("F#", "maj");
    const g = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: Fs, key: D }], beatAt).filter((f) => f.pitch === 67);
    expect(g[0].kind).toBe("passing");
    for (const variant of ["plain", "surprise", "jazz"] as HarmonyVariant[]) {
      expect(fitCost(g, VARIANT_RULES[variant], 0, Fs, D).cost).toBeGreaterThanOrEqual(VARIANT_RULES[variant].fit.friction);
    }
  });

  it("kleine None am Dominantseptakkord mit Dominantfunktion: nicht wie eine Reibung (Ausnahme)", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    // G7sus4 (Dominante in C-Dur) – A♭ ist dort keine Spannung, also Durchgang: G A♭ A auf der 2 bzw. 2+
    const notes = [{ start: 0.5, beats: 0.5, pitch: 67 }, { start: 1, beats: 0.5, pitch: 68 }, { start: 1.5, beats: 0.5, pitch: 69 }];
    const C: Key = { tonic: "C", scale: "major" };
    const G7sus = makeChord("G", "7sus4");
    const ab = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: G7sus, key: C }], beatAt).filter((f) => f.pitch === 68);
    if (ab[0].kind === "passing") expect(fitCost(ab, VARIANT_RULES.plain, 0, G7sus, C).cost).toBeLessThan(VARIANT_RULES.plain.fit.friction * 0.5);
  });
});

describe("Kosten der Melodie: alterierte Spannungen", () => {
  it("G (♯9) auf der schweren Zählzeit über E7 in A-Moll: wie eine Reibung außer in Jazzig", () => {
    const meter: Meter = { num: 6, den: 8 };
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 3 }], meter));
    const notes = [{ start: 0, beats: 1, pitch: 74 }, { start: 1, beats: 0.5, pitch: 71 }, { start: 1.5, beats: 0.75, pitch: 67 }, { start: 2.25, beats: 0.25, pitch: 69 }];
    const E7 = makeChord("E", "7");
    const g = melodyFitsOver(notes, [{ start: 0, beats: 3, chord: E7, key: Am }], beatAt).filter((f) => f.pitch === 67);
    expect(g[0]).toMatchObject({ kind: "tension", altered: true, accent: "strong" });
    for (const variant of ["plain", "color", "rock", "surprise"] as HarmonyVariant[]) {
      expect(fitCost(g, VARIANT_RULES[variant], 0, E7, Am).cost).toBeGreaterThanOrEqual(VARIANT_RULES[variant].fit.friction * 0.75);
    }
    expect(fitCost(g, VARIANT_RULES.jazz, 0, E7, Am).cost).toBeLessThan(1);
  });

  it("leitereigene Alteration: F (Halbe, Eins) → E über E7 in A-Moll kostet wie eine Spannung, nicht wie eine Reibung", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    const notes = [{ start: 0, beats: 2, pitch: 65 }, { start: 2, beats: 2, pitch: 64 }];
    const E7 = makeChord("E", "7");
    const fits = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: E7, key: Am }], beatAt);
    expect(fits[0]).toMatchObject({ kind: "tension", altered: true, accent: "downbeat" });
    for (const variant of ["plain", "color", "rock", "surprise", "jazz"] as HarmonyVariant[]) {
      const rules = VARIANT_RULES[variant];
      // F: Spannung × 2 Beats × Eins; E: Akkordton
      expect(fitCost(fits, rules, 0, E7, Am).cost).toBeCloseTo(rules.fit.tension * 2 * 2, 9);
      expect(fitCost(fits, rules, 0, E7, Am).cost).toBeLessThan(rules.fit.friction);
    }
    // Alternativen (Melodie mit den Gewichten von Farbig): unter „F → E“ zwischen Am und Am steht E7 vorn (in Jazzig mit
    // der Option ♭9 der Melodie)
    const alts = harmonyAlternatives({
      notes, start: 0, beats: 4, key: Am, beatAt, prev: { chord: makeChord("A", "m"), key: Am }, next: { chord: makeChord("A", "m"), key: Am },
    });
    expect(alts[0].chord).toMatchObject({ root: "E", quality: "7" });
  });

  it("leiterfremde Alteration: A♭ (Halbe, Eins) → G über G7 in C-Dur kostet wie eine Reibung außer in Jazzig", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    const C: Key = { tonic: "C", scale: "major" };
    const notes = [{ start: 0, beats: 2, pitch: 68 }, { start: 2, beats: 2, pitch: 67 }];
    const G7 = makeChord("G", "7");
    const fits = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: G7, key: C }], beatAt);
    expect(fits[0]).toMatchObject({ kind: "tension", altered: true });
    for (const variant of ["plain", "color", "rock", "surprise"] as HarmonyVariant[]) {
      expect(fitCost(fits, VARIANT_RULES[variant], 0, G7, C).cost).toBeGreaterThanOrEqual(VARIANT_RULES[variant].fit.friction);
    }
    expect(fitCost(fits, VARIANT_RULES.jazz, 0, G7, C).cost).toBeLessThan(1);
  });
});

describe("Harmonisieren der Test-Melodien: kein eindeutig falscher Akkord", () => {
  it("Schlicht: kein Querstand bzw. keine kleine None über dem Grundton (≥ ½ Beat) – Prüfung nach Tonhöhen", () => {
    // unabhängig von den Kosten der Suche, nach Tonhöhen; Querstand nur mit gleichem Stammton (A über E-Dur in A-Moll
    // ist eine kleine Sekunde zur Terz, kein Querstand – die Vorausnahme der Tonika in Greensleeves bleibt erlaubt)
    const hits: string[] = [];
    for (const m of TEST_MELODIES) {
      const { p, notes } = projectOf(m);
      for (const rhythm of RHYTHMS) {
        const plan = p.harmonizePlan({ variant: "plain", rhythm })!;
        for (const c of plan.chords) {
          const root = chroma(c.chord.root);
          const pcs = pcsOf(c.chord);
          for (const x of notes) {
            if (x.beats < 0.5 || x.start < c.start - 1e-9 || x.start >= c.start + c.beats - 1e-9) continue;
            const pc = pcOf(x.pitch);
            if (pcs.includes(pc)) continue;
            if (crossRelation(pc, c.chord, c.key) || pcOf(pc - root) === 1) hits.push(`${m.id} ${rhythm}: ${slotSymbol(c.chord)} @${c.start} Melodie ${pc}`);
          }
        }
      }
    }
    expect(hits).toEqual([]);
  }, 120_000);

  it("Greensleeves Schlicht: E-Dur unter „B G♯ E A“ bleibt (A als Vorausnahme ist kein Querstand)", () => {
    const { p } = projectOf(TEST_MELODIES.find((x) => x.id === "04-greensleeves")!);
    for (const rhythm of ["bar", "free"] as HarmonyRhythm[]) {
      const plan = p.harmonizePlan({ variant: "plain", rhythm })!;
      // Takt 5 (Auftakt-Takt 1 mitgezählt): Beats 12–15
      const at = plan.chords.find((c) => c.start <= 12 + 1e-9 && c.start + c.beats > 12 + 1e-9)!;
      expect(slotSymbol(at.chord)).toBe("E");
    }
  }, 60_000);

  it("alle fünf Stufen (wie im Reiter, mit Abstand): keine Querstände eines Durchgangs, leiterfremde Alterationen nur in Jazzig", () => {
    const hits: string[] = [];
    for (const m of TEST_MELODIES) {
      const { p, notes } = projectOf(m);
      for (const rhythm of RHYTHMS) {
        for (const { variant, plan } of p.harmonizeVariants(rhythm, true)) {
          expect(plan).not.toBeNull();
          for (const h of wrongTones(p, plan!, notes, variant)) hits.push(`${m.id} ${rhythm} ${variant}: ${h}`);
        }
      }
    }
    expect(hits).toEqual([]);
  }, 300_000);

  it("Überraschend: kein F♯-Dur unter einem G (Ode, „F♯ F♯ G A“) und kein A-Dur unter einem C des A-Moll-Hooks", () => {
    const ode = projectOf(TEST_MELODIES.find((x) => x.id === "02-ode")!);
    const hook = projectOf(TEST_MELODIES.find((x) => x.id === "07-pophook")!);
    const covers = (c: { start: number; beats: number }, n: AbsNote) => n.start >= c.start - 1e-9 && n.start < c.start + c.beats - 1e-9;
    for (const rhythm of RHYTHMS) {
      const odePlan = ode.p.harmonizeVariants(rhythm, true).find((x) => x.variant === "surprise")!.plan!;
      const fsUnderG = odePlan.chords.filter((c) => c.chord.root === "F#" && pcsOf(c.chord).includes(10) &&
        ode.notes.some((n) => pcOf(n.pitch) === 7 && covers(c, n)));
      expect(fsUnderG.map((c) => `${rhythm} @${c.start}`)).toEqual([]);
      const hookPlan = hook.p.harmonizeVariants(rhythm, true).find((x) => x.variant === "surprise")!.plan!;
      const aUnderC = hookPlan.chords.filter((c) => c.chord.root === "A" && pcsOf(c.chord).includes(1) &&
        hook.notes.some((n) => pcOf(n.pitch) === 0 && n.beats >= 0.5 && covers(c, n)));
      expect(aUnderC.map((c) => `${rhythm} @${c.start} ${slotSymbol(c.chord)}`)).toEqual([]);
    }
  }, 120_000);

  it("Greensleeves Farbig: kein E7 unter G auf schwerer Zeit (♯9 gegen G♯)", () => {
    const { p, notes } = projectOf(TEST_MELODIES.find((x) => x.id === "04-greensleeves")!);
    const beatAt = accentIn(barMap(p.items, p.meter));
    for (const rhythm of [...RHYTHMS, "pulse"] as HarmonyRhythm[]) {
      const plan = p.harmonizeVariants(rhythm, true).find((x) => x.variant === "color")!.plan!;
      const bad = plan.chords.filter((c) => c.chord.root === "E" && c.chord.quality === "7" && notes.some((n) => pcOf(n.pitch) === 7 &&
        n.start >= c.start - 1e-9 && n.start < c.start + c.beats - 1e-9 && ["strong", "downbeat"].includes(beatAt(n.start).accent)));
      expect(bad.map((c) => `${rhythm} @${c.start}`)).toEqual([]);
    }
  }, 120_000);
});

describe("kurze chromatische Durchgänge über V7 verdrängen die Septime nicht", () => {
  const FOUR: Meter = { num: 4, den: 4 };
  const C: Key = { tonic: "C", scale: "major" };
  const F: Key = { tonic: "F", scale: "major" };
  const CASES: { id: string; key: Key; text: string; dominant: string }[] = [
    { id: "C-Dur, F E♭ D B G (Achtel-Durchgang ♭13)", key: C, text: "e5:1 g5:1 c6:1 g5:1 | f5:.5 eb5:.5 d5:1 b4:1 g4:1 | c5:4", dominant: "G7" },
    { id: "F-Dur, D D♭ C B♭ G (16tel ♭9)", key: F, text: "a4:1 c5:1 f5:1 c5:1 | d5:.75 db5:.25 c5:1 bb4:1 g4:1 | a4:1 g4:1 f4:2", dominant: "C7" },
    { id: "C-Dur, A A♭ G F D (16tel ♭9)", key: C, text: "e5:1 g5:1 c6:1 g5:1 | a5:.75 ab5:.25 g5:1 f5:1 d5:1 | e5:1 d5:1 c5:2", dominant: "G7" },
  ];
  const setupCase = (c: (typeof CASES)[number]) => {
    const notes = parseMelody(c.text, FOUR);
    const items = distributeNotes(Array.from({ length: 3 }, (_, i): TimelineItem => ({ id: `nc${i}`, chord: null, beats: 4 })), notes);
    return { notes, items, p: new ProjectStore({ ...defaultProjectData(), key: c.key, meter: FOUR, items }) };
  };

  for (const c of CASES) {
    it(`${c.id}: ${c.dominant} kostet keine Reibung, Farbig je Takt setzt ${c.dominant}`, () => {
      const { notes, items, p } = setupCase(c);
      const beatAt = accentIn(barMap(items, FOUR));
      const bar2 = notes.filter((n) => n.start >= 4 && n.start < 8);
      const chord = makeChord(c.dominant.slice(0, -1), "7");
      const cost = fitCost(melodyFitsOver(bar2, [{ start: 4, beats: 4, chord, key: c.key }], beatAt), VARIANT_RULES.color, 4, chord, c.key).cost;
      expect(cost).toBeLessThan(VARIANT_RULES.color.fit.friction * 0.25);
      const color = p.harmonizeVariants("bar", true).find((x) => x.variant === "color")!.plan!;
      expect(color.chords.map((x) => slotSymbol(x.chord))[1]).toBe(c.dominant);
    });
  }

  it("dieselbe Alteration ab ½ Beat bzw. betont kostet weiter wie eine Reibung (A♭ als Viertel auf der 2 über G7 in C-Dur)", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], FOUR));
    const notes = [{ start: 0, beats: 1, pitch: 79 }, { start: 1, beats: 1, pitch: 80 }, { start: 2, beats: 1, pitch: 79 }, { start: 3, beats: 1, pitch: 77 }];
    const G7 = makeChord("G", "7");
    const ab = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: G7, key: C }], beatAt).filter((f) => f.pitch === 80);
    expect(ab[0]).toMatchObject({ kind: "tension", altered: true, accent: "light" });
    expect(fitCost(ab, VARIANT_RULES.color, 0, G7, C).cost).toBeGreaterThanOrEqual(VARIANT_RULES.color.fit.friction);
    expect(fitCost(ab, VARIANT_RULES.jazz, 0, G7, C).cost).toBeLessThan(1);
  });
});

describe("Halbton unter der großen Terz", () => {
  it("G♯ (schwere Zählzeit) über F-Dur in A-Moll kostet wie eine Reibung; A über E-Dur (Halbton über der Terz) nicht", () => {
    const meter: Meter = { num: 6, den: 8 };
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 3 }], meter));
    // Greensleeves Takt 15: C B A G♯ F♯ G♯
    const notes = [
      { start: 0, beats: 0.75, pitch: 72 }, { start: 0.75, beats: 0.25, pitch: 71 }, { start: 1, beats: 0.5, pitch: 69 },
      { start: 1.5, beats: 0.75, pitch: 68 }, { start: 2.25, beats: 0.25, pitch: 66 }, { start: 2.5, beats: 0.5, pitch: 68 },
    ];
    const Fmaj = makeChord("F", "maj");
    const gs = melodyFitsOver(notes, [{ start: 0, beats: 3, chord: Fmaj, key: Am }], beatAt).filter((f) => f.pitch === 68 && f.start === 1.5);
    expect(gs[0].accent).toBe("strong");
    for (const variant of ["plain", "color", "rock", "jazz", "surprise"] as HarmonyVariant[]) {
      expect(fitCost(gs, VARIANT_RULES[variant], 0, Fmaj, Am).cost).toBeGreaterThanOrEqual(VARIANT_RULES[variant].fit.friction * 0.75);
    }
    const a = [{ start: 0, beats: 1, pitch: 71 }, { start: 1, beats: 0.5, pitch: 68 }, { start: 1.5, beats: 1, pitch: 64 }, { start: 2.5, beats: 0.5, pitch: 69 }];
    const E = makeChord("E", "maj");
    const fa = melodyFitsOver(a, [{ start: 0, beats: 3, chord: E, key: Am }], beatAt).filter((f) => f.pitch === 69);
    expect(fitCost(fa, VARIANT_RULES.rock, 0, E, Am).cost).toBeLessThan(VARIANT_RULES.rock.fit.friction * 0.1);
  });

  it("♯9 über einem Dominantseptakkord: in Jazzig erlaubt (Blues-/Jazzfarbe), sonst wie eine Reibung", () => {
    const beatAt = accentIn(barMap([{ id: "x", chord: null, beats: 4 }], { num: 4, den: 4 }));
    // C7 als I7 (Blues) in C-Dur: E♭ auf der 3, eine Halbe
    const notes = [{ start: 0, beats: 2, pitch: 67 }, { start: 2, beats: 2, pitch: 63 }];
    const C7 = makeChord("C", "7");
    const C: Key = { tonic: "C", scale: "major" };
    const eb = melodyFitsOver(notes, [{ start: 0, beats: 4, chord: C7, key: C }], beatAt).filter((f) => f.pitch === 63);
    expect(fitCost(eb, VARIANT_RULES.jazz, 0, C7, C).cost).toBeLessThan(1);
    for (const variant of ["plain", "color", "rock", "surprise"] as HarmonyVariant[]) {
      expect(fitCost(eb, VARIANT_RULES[variant], 0, C7, C).cost).toBeGreaterThanOrEqual(VARIANT_RULES[variant].fit.friction);
    }
  });

  it("Greensleeves Rockig je Takt: in Takt 15 kein Dur-Akkord, dessen große Terz einen Halbton über einem langen bzw. betonten Melodieton liegt", () => {
    const { p, notes } = projectOf(TEST_MELODIES.find((x) => x.id === "04-greensleeves")!);
    const beatAt = accentIn(barMap(p.items, p.meter));
    const rock = p.harmonizeVariants("bar", true).find((x) => x.variant === "rock")!.plan!;
    const bar15 = p.barMap[15];
    const chords = rock.chords.filter((c) => c.start < bar15.start + bar15.length - 1e-9 && c.start + c.beats > bar15.start + 1e-9);
    for (const c of chords) {
      const third = pcOf(chroma(c.chord.root) + 4);
      if (!chordIntervals(c.chord).includes("3M")) continue;
      const bad = notes.filter((n) => n.start >= bar15.start - 1e-9 && n.start < bar15.start + bar15.length - 1e-9 &&
        pcOf(n.pitch + 1) === third && (n.beats >= 0.5 || beatAt(n.start).accent === "strong"));
      expect(bad.map((n) => `${slotSymbol(c.chord)} @${n.start}`)).toEqual([]);
    }
  }, 60_000);
});
