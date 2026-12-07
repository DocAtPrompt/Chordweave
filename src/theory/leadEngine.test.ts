import { describe, expect, it } from "vitest";
import { makeChord, type Chord, type Quality, type VoicingId } from "./chords";
import { bassPc } from "./chordTones";
import { leadCandidates, realizeVoices, topChoices } from "./leadCandidates";
import { leadMetrics, leadSequence, leadStep, matchVoices, pairContext, transitionCost, type Violation, type ViolationKind } from "./leadEngine";
import { STYLE_RULES, type LeadStyle } from "./leadStyles";
import { chroma, midiToName } from "./notes";
import { suggestBass } from "./bassSuggestions";
import { diatonicChords } from "./diatonic";
import type { Key } from "./scales";
import { voiceChord } from "./voicing";

/** „C F G:7“ → Akkorde (Qualität nach dem Doppelpunkt, sonst Dur). */
const seq = (s: string, extra: Partial<Chord> = {}): Chord[] =>
  s.split(" ").map((t) => {
    const [r, q] = t.split(":");
    return makeChord(r, (q ?? "maj") as Quality, extra);
  });
const names = (c: Chord) => voiceChord(c).map(midiToName).join(" ");
const kinds = (cs: Chord[], style: LeadStyle): ViolationKind[] => leadMetrics(cs, style).violations.map((v) => v.kind);
const upper = (c: Chord) => voiceChord(c).slice(1);

describe("Lehrbuch Klassisch (vierstimmiger Satz, enge Lage)", () => {
  const lead = (s: string) => leadSequence(seq(s), "classical");

  it("Kadenz I–IV–V–I in C: Grundton liegen, Gegenbewegung IV–V, Leitton aufwärts", () => {
    const r = lead("C F G C");
    // Bass: bis zur Quinte frei (Quintsprung abwärts = Quartsprung aufwärts), Lage-Mitte entscheidet
    expect(r.map(names)).toEqual(["C3 C4 E4 G4", "F2 C4 F4 A4", "G2 B3 D4 G4", "C3 C4 E4 G4"]);
    expect(kinds(r, "classical")).toEqual([]);
    expect(leadMetrics(r, "classical").topLeaps).toBe(0);
  });

  it("Kadenz i–iv–V–i in a-Moll: Gis im Sopran steigt nach A", () => {
    const r = lead("A:m D:m E A:m");
    expect(r.map(names)).toEqual(["A2 C4 E4 A4", "D2 D4 F4 A4", "E2 B3 E4 Ab4", "A2 C4 E4 A4"]);
    expect(kinds(r, "classical")).toEqual([]);
  });

  it("Kadenz mit D7: Septime abwärts, Leitton aufwärts", () => {
    const r = lead("C F G:7 C");
    const [, , g7, c] = r.map(upper);
    const f = g7.find((n) => n % 12 === 5)!;
    const b = g7.find((n) => n % 12 === 11)!;
    expect(c).toContain(f - 1);
    expect(c).toContain(b + 1);
    expect(kinds(r, "classical")).toEqual([]);
  });

  it("Trugschluss V–vi: Leitton aufwärts, Terz der vi verdoppelt, übrige Stimmen abwärts", () => {
    // V–vi ist erst mit Tonart von I–ii zu unterscheiden: Tonart wie im Store (`chordKeys`)
    const C: Key = { tonic: "C", scale: "major" };
    const r = leadSequence(seq("C G A:m"), "classical", { keys: [C, C, C] });
    expect(r.map(names)).toEqual(["C3 E4 G4 C5", "G2 D4 G4 B4", "A2 C4 E4 C5"]);
    const am = upper(r[2]);
    expect(am.filter((n) => n % 12 === 0).length).toBe(2);
    expect(kinds(r, "classical")).toEqual([]);
  });

  it("Quintfallsequenz I–IV–vii°–iii–vi–ii–V–I: ohne Verstöße, Sopran stufenweise", () => {
    const r = lead("C F B:dim E:m A:m D:m G C");
    expect(kinds(r, "classical")).toEqual([]);
    const m = leadMetrics(r, "classical");
    expect(m.topLeaps).toBe(0);
    expect(m.movement).toBeLessThanOrEqual(4);
  });

  it("drei Oberstimmen, nie mehr als eine Oktave Sopran–Tenor, Leitton nie verdoppelt", () => {
    const r = lead("C A:m D:m7 G:7 E:7 A:m F G:7 C");
    for (const c of r) {
      const u = upper(c);
      expect(u.length).toBe(3);
      expect(u[2] - u[0]).toBeLessThanOrEqual(12);
    }
    expect(kinds(r, "classical")).not.toContain("doubledLeadingTone");
  });

  it("Septakkord mit Optionen: Terz, Septime und höchste Option klingen", () => {
    const [c] = leadSequence([makeChord("G", "7", { extensions: ["9", "13"] })], "classical");
    const pcs = upper(c).map((n) => n % 12).sort((a, b) => a - b);
    expect(pcs).toEqual([4, 5, 11]); // E (13), F (7), H (3)
  });
});

describe("Lehrbuch Jazz/Pop (Guide Tones)", () => {
  // In ii–V–I bleibt die Terz des ii als Septime des V liegen, die Septime des ii fällt zur Terz des V (7 → 3);
  // V–I ebenso ([Lev], Kap. „Guide Tones“).
  for (const voicing of ["close", "drop2", "shell"] as VoicingId[]) {
    it(`ii–V–I (${voicing}): 3 bleibt, 7 → 3 einen Halbton abwärts`, () => {
      const [dm, g, c] = leadSequence(seq("D:m7 G:7 C:maj7", { voicing }), "jazzPop").map(upper);
      const at = (u: number[], pc: number) => u.find((n) => n % 12 === pc)!;
      expect(g).toContain(at(dm, 5)); // F bleibt
      expect(g).toContain(at(dm, 0) - 1); // C → H
      expect(c).toContain(at(g, 5) - 1); // F → E
      expect(c).toContain(at(g, 11)); // H bleibt (Septime von Cmaj7)
    });
  }

  it("Quintfall mit Septakkorden: Guide Tones stufenweise, Oberstimme ohne Sprünge", () => {
    const r = leadSequence(seq("C:maj7 F:maj7 B:m7b5 E:7 A:m7 D:m7 G:7 C:maj7"), "jazzPop");
    expect(kinds(r, "jazzPop")).toEqual([]);
    expect(leadMetrics(r, "jazzPop").topLeaps).toBe(0);
  });

  it("Pop I–V–vi–IV: kleine Bewegung, keine Parallelen in den Außenstimmen", () => {
    const r = leadSequence(seq("C G A:m F C G A:m F"), "jazzPop");
    expect(kinds(r, "jazzPop")).toEqual([]);
    expect(leadMetrics(r, "jazzPop").movement).toBeLessThanOrEqual(3.5);
  });

  it("Blues mit Dominantseptakkorden: Leitton darf zur Septime des Folgeakkords fallen (E → Es in C7–F7)", () => {
    const r = leadSequence(seq("C:7 F:7 C:7 G:7 F:7 C:7"), "jazzPop");
    expect(kinds(r, "jazzPop")).not.toContain("leadingTone");
  });
});

describe("Regeln einzeln", () => {
  const cls = STYLE_RULES.classical;
  const jazz = STYLE_RULES.jazzPop;

  it("Dominantfunktion aus dem Folgeakkord: Leitton und Septime", () => {
    expect(pairContext(makeChord("G", "7"), makeChord("C", "maj"), cls)).toMatchObject({ lt: 11, seventh: 5, ltFree: true });
    // Trugschluss vom Dreiklang aus nur mit Tonart (ohne ist V–vi nicht von I–ii zu unterscheiden)
    expect(pairContext(makeChord("G", "maj"), makeChord("A", "m"), cls).lt).toBe(-1);
    expect(pairContext(makeChord("G", "maj"), makeChord("A", "m"), cls, { tonic: "C", scale: "major" })).toMatchObject({ lt: 11, ltFree: false });
    expect(pairContext(makeChord("B", "dim"), makeChord("C", "maj"), cls)).toMatchObject({ lt: 11 });
    expect(pairContext(makeChord("C", "maj"), makeChord("G", "maj"), cls).lt).toBe(-1);
    // große Septime: im klassischen Satz aufzulösen, im Jazz nicht
    expect(pairContext(makeChord("C", "maj7"), makeChord("F", "maj7"), cls).seventh).toBe(11);
    expect(pairContext(makeChord("C", "maj7"), makeChord("F", "maj7"), jazz).seventh).toBe(-1);
  });

  const v = (bass: number, up: number[], chord: Chord) => ({ ...realizeVoices({ ...chord, customNotes: [bass, ...up] }), chord });

  it("offene Quintparallele: klassisch zwischen allen Stimmen, Jazz nur in den Außenstimmen", () => {
    const c = makeChord("C", "maj");
    const d = makeChord("D", "maj");
    const a = v(48, [55, 64, 72], c); // G4 über C3 als Quinte (Mittelstimme)
    const b = v(50, [57, 66, 74], d);
    const out: Violation[] = [];
    transitionCost(a, b, pairContext(c, d, cls), cls, out);
    expect(out.map((x) => x.kind)).toContain("parallelFifths");
    const jout: Violation[] = [];
    transitionCost(a, b, pairContext(c, d, jazz), jazz, jout);
    expect(jout.map((x) => x.kind)).not.toContain("parallelFifths");
    // Außenstimmen: Oktave C3–C5 → D3–D5 zählt auch im Jazz
    expect(jout.map((x) => x.kind)).toContain("parallelOctaves");
  });

  it("Zuordnung der Oberstimmen bei ungleicher Stimmenzahl (monoton, kleinste Bewegung)", () => {
    expect(matchVoices([60, 64, 67], [60, 64, 67, 71])).toMatchObject({ ia: [0, 1, 2], ib: [0, 1, 2], cost: 4 });
    expect(matchVoices([59, 62, 65, 67], [60, 64, 67]).cost).toBe(4);
  });

  it("Bass bleibt (Tonklasse), Umkehrung ist Nutzerwahl", () => {
    const chords = [makeChord("C", "maj"), makeChord("G", "maj", { inversion: 1 }), makeChord("A", "m"), makeChord("F", "maj", { bass: "C" })];
    for (const style of ["classical", "jazzPop"] as LeadStyle[]) {
      const r = leadSequence(chords, style);
      r.forEach((c, i) => {
        expect(voiceChord(c)[0] % 12).toBe(bassPc(chords[i]));
        expect(c.inversion).toBe(chords[i].inversion);
        expect(c.bass).toBe(chords[i].bass);
        expect(c.split).toBe(true);
      });
    }
  });

  it("Festgenagelte Akkorde bleiben und wirken als Fixpunkte", () => {
    const pinned = makeChord("G", "maj", { split: true, octave: 5, pinned: true });
    const chords = [makeChord("C", "maj"), pinned, makeChord("C", "maj")];
    const r = leadSequence(chords, "jazzPop");
    expect(r[1]).toBe(pinned);
    // Nachbarn werden an die hohe Lage angepasst
    expect(upper(r[0])[0]).toBeGreaterThan(upper(leadSequence([chords[0]], "jazzPop")[0])[0]);
    expect(leadSequence(chords, "jazzPop", { includePinned: true })[1]).not.toBe(pinned);
  });

  it("Bereich: nur [from, to) wird neu geführt, die Nachbarn zählen", () => {
    const chords = leadSequence(seq("C F G C A:m D:m"), "jazzPop");
    const moved = chords.map((c) => ({ ...c, octave: c.octave + 1 }));
    const r = leadSequence(moved, "jazzPop", { from: 2, to: 4 });
    expect(r[0]).toBe(moved[0]);
    expect(r[1]).toBe(moved[1]);
    expect(r[4]).toBe(moved[4]);
    expect(r[5]).toBe(moved[5]);
  });

  it("Spitzenton-Vorgabe hat Vorrang", () => {
    const chords = seq("C F G C");
    for (const top of topChoices(chords[2], "jazzPop")) {
      const withTop = chords.map((c, i) => (i === 2 ? { ...c, top } : c));
      const r = leadSequence(withTop, "jazzPop");
      const u = upper(r[2]);
      expect(((u[u.length - 1] - 7) % 12 + 12) % 12).toBe(top);
    }
  });

  it("Einzelschritt vom Vorgänger (Einfügen/Live) wie in der Folge", () => {
    const g = leadStep(leadSequence(seq("C"), "classical")[0], makeChord("G", "7"), "classical");
    expect(names(g)).toBe("G2 B3 F4 G4");
    expect(leadStep(null, makeChord("C", "maj"), "jazzPop").split).toBe(true);
    const custom = makeChord("C", "maj", { customNotes: [48, 60, 64] });
    expect(leadStep(makeChord("G", "maj"), custom, "jazzPop")).toBe(custom);
  });

  it("deterministisch", () => {
    const chords = seq("C A:m F G E:m A:m D:m7 G:7 C", { voicing: "drop2" });
    expect(leadSequence(chords, "jazzPop")).toEqual(leadSequence(chords, "jazzPop"));
  });

  it("Ergebnis klingt wie gewählt: voiceChord liefert ohne Kontext die Töne des Kandidaten", () => {
    for (const style of ["classical", "jazzPop"] as LeadStyle[]) {
      for (const cand of leadCandidates(makeChord("D", "m7", { extensions: ["9"] }), style)) {
        expect(voiceChord(cand.chord)).toEqual([cand.bass, ...cand.upper]);
      }
    }
  });
});

describe("Bass-Oktave", () => {
  const basses = (cs: Chord[]) => cs.map((c) => voiceChord(c)[0]);

  it("Kanon in D: der Bass nimmt in beiden Stilen die Oktave nächst dem vorigen Basston (kein Sprung über den Tritonus)", () => {
    for (const style of ["classical", "jazzPop"] as LeadStyle[]) {
      const b = basses(leadSequence(seq("D A B:m F#:m G D G A"), style));
      for (let i = 1; i < b.length; i++) expect(Math.abs(b[i] - b[i - 1]), `${style} ${i}`).toBeLessThanOrEqual(6);
    }
  });

  it("Kanon Jazz/Pop: Bass weicht der Außenstimmen-Parallele nicht per Oktavsprung aus (A2 → B2, vorher B1)", () => {
    const b = basses(leadSequence(seq("D A B:m F#:m G D G A"), "jazzPop"));
    expect(b.map(midiToName)).toEqual(["D3", "A2", "B2", "F#2", "G2", "D2", "G2", "A2"]);
  });

  it("Pop I–V–vi–IV per Einzelschritt (Einfügen/Live): Bass A2, nicht A1 – die Gegenoktave kostet wie die Parallele", () => {
    // wie das Einfügen in der Timeline: der erste Akkord bleibt, wie er ist (C3 + C4 E4 G4), die übrigen per Einzelschritt
    const led: Chord[] = [{ ...seq("C")[0], split: true }];
    for (const c of seq("G A:m F")) led.push(leadStep(led[led.length - 1], c, "jazzPop"));
    // vorher [48|60 64 67] [43|59 62 67] [33|60 64 69] [41|60 65 69]: G2 → A1 wich der Oktave G2/G4 → A2/A4 aus
    expect(basses(led).map(midiToName)).toEqual(["C3", "G2", "A2", "F2"]);
    expect(STYLE_RULES.jazzPop.w.antiParallelOuter).toBeGreaterThanOrEqual(STYLE_RULES.jazzPop.w.parallelOuter);
  });

  it("Basston (Tonklasse) bleibt; Mindestabstand zu den Oberstimmen bleibt eine Oktave", () => {
    const r = leadSequence(seq("C F G C A:m D:m G C"), "jazzPop");
    r.forEach((c, i) => {
      const [bass, ...up] = voiceChord(c);
      expect(bass % 12).toBe(bassPc(seq("C F G C A:m D:m G C")[i]));
      expect(up[0] - bass).toBeGreaterThanOrEqual(12);
    });
  });
});

describe("Kennzahlen", () => {
  it("Bewegung, Sprünge der Oberstimme, Verstöße als Daten", () => {
    const c = (notes: number[]) => makeChord("C", "maj", { customNotes: notes });
    const g = (notes: number[]) => makeChord("G", "maj", { customNotes: notes });
    const m = leadMetrics([c([48, 60, 64, 67]), g([43, 55, 59, 62]), c([48, 60, 64, 67])], "classical");
    expect(m.changes).toBe(2);
    expect(m.movement).toBe(15);
    expect(m.topLeaps).toBe(2);
    expect(m.violations.filter((x) => x.kind === "parallelOctaves").length).toBeGreaterThan(0);
    expect(m.violations[0]).toHaveProperty("index");
  });
});

describe("Stimmführung: Dominante mit Tonart, Leitton, Septime, Bass, Lage", () => {
  const C: Key = { tonic: "C", scale: "major" };
  const cls = STYLE_RULES.classical;
  const both: LeadStyle[] = ["classical", "jazzPop"];
  const keysOf = (n: number, k: Key = C) => Array.from({ length: n }, () => k);

  it("I–ii in Gegenbewegung zum Bass (E → D) ist kein unaufgelöster Leitton – ohne und mit Tonart", () => {
    const c = makeChord("C", "maj", { split: true, octave: 4, upper: [0, 4, 7], bassOctave: 2 }); // C2 | C4 E4 G4
    const dm = makeChord("D", "m", { split: true, octave: 3, upper: [7, 12, 15], bassOctave: 2 }); // D2 | A3 D4 F4
    expect(voiceChord(dm)).toEqual([38, 57, 62, 65]);
    for (const st of both) {
      expect(kinds([c, dm], st), st).toEqual([]);
      expect(leadMetrics([c, dm], st, undefined, keysOf(2)).violations, st).toEqual([]);
    }
  });

  it("I–IVmaj7 mit liegender (vorbereiteter) Septime ist kein Leitton-Fehler (klassisch)", () => {
    expect(kinds(leadSequence(seq("C F:maj7 G:7 C"), "classical"), "classical")).toEqual([]);
    const withKeys = leadSequence(seq("C F:maj7 G:7 C"), "classical", { keys: keysOf(4) });
    expect(leadMetrics(withKeys, "classical", undefined, keysOf(4)).violations).toEqual([]);
  });

  it("mit Tonart: I–IV und I–ii sind keine Dominante, V7/IV, V/ii (leiterfremde Terz) und V–vi schon", () => {
    expect(pairContext(makeChord("C", "maj"), makeChord("F", "maj"), cls, C).lt).toBe(-1);
    expect(pairContext(makeChord("C", "maj"), makeChord("D", "m"), cls, C).lt).toBe(-1);
    expect(pairContext(makeChord("C", "7"), makeChord("F", "maj"), cls, C).lt).toBe(4);
    expect(pairContext(makeChord("A", "maj"), makeChord("D", "m"), cls, C).lt).toBe(1);
    expect(pairContext(makeChord("G", "maj"), makeChord("A", "m"), cls, C)).toMatchObject({ lt: 11, ltFree: false });
    expect(pairContext(makeChord("G", "maj"), makeChord("C", "maj"), cls, C)).toMatchObject({ lt: 11, ltFree: true });
    // a-Moll: E-Dur ist V (G♯ leiterfremd im natürlichen Moll), E – F Trugschluss
    expect(pairContext(makeChord("E", "maj"), makeChord("F", "maj"), cls, { tonic: "A", scale: "minor" }).lt).toBe(8);
    // ohne Tonart: Ganzton aufwärts nur beim Septakkord (V7–vi), Dreiklang I–ii nicht
    expect(pairContext(makeChord("C", "maj"), makeChord("D", "m"), cls).lt).toBe(-1);
    expect(pairContext(makeChord("G", "7"), makeChord("A", "m"), cls).lt).toBe(11);
  });

  it("Bass-Vorschlag mit Tonart: I6 vor ii (Em – C/E – Dm) wird klassisch vorgeschlagen (I ist keine Dominante)", () => {
    const s = suggestBass(seq("E:m C D:m"), "classical", new Set(), keysOf(3));
    expect(s.map((x) => x.inversion)).toEqual([1]);
    // V6 vor I bleibt gesperrt, wenn der Leitton im Bass nicht aufwärts geht (E – G/B – A … hier: Em – G/B – C geht aufwärts)
    expect(suggestBass(seq("E:m G A:m"), "classical", new Set(), keysOf(3)).every((x) => x.inversion !== 1 || x.after[2] === "C")).toBe(true);
  });

  it("frei abspringender Leitton in der Mittelstimme (V–I) kostet, zählt aber nicht als Verstoß", () => {
    const g = makeChord("G", "maj", { split: true, octave: 3, upper: [4, 7, 12], bassOctave: 2 }); // G2 | B3 D4 G4
    const c = makeChord("C", "maj", { split: true, octave: 3, upper: [7, 12, 16], bassOctave: 2 }); // C2 | G3 C4 E4
    expect(voiceChord(g)).toEqual([43, 59, 62, 67]);
    expect(voiceChord(c)).toEqual([36, 55, 60, 64]);
    expect(leadMetrics([g, c], "classical").violations).toEqual([]);
    const free = transitionCost(realizeVoices(g), realizeVoices(c), pairContext(g, c, cls), cls);
    expect(free).toBeGreaterThan(0);
  });

  it("vii°6–I: die verminderte Quinte (Septime des verkürzten D7) löst sich abwärts auf (F → E)", () => {
    for (const first of ["F", "D:m", "C", "A:m"]) {
      const [p, q] = first.split(":");
      const chords = [makeChord(p, (q ?? "maj") as Quality), makeChord("B", "dim", { inversion: 1 }), makeChord("C", "maj")];
      const r = leadSequence(chords, "classical", { keys: keysOf(3) });
      const a = upper(r[1]);
      const b = upper(r[2]);
      const m = matchVoices(a, b);
      const fi = a.findIndex((n) => n % 12 === 5);
      expect(fi, first).toBeGreaterThanOrEqual(0);
      expect(b[m.ib[m.ia.indexOf(fi)]] - a[fi], `${first}: ${r.map(names).join(" | ")}`).toBe(-1);
    }
  });

  it("Leitton der Tonart in V und vii° nie verdoppelt, auch in der Quintfallsequenz (klassisch, mit Tonart)", () => {
    for (const tonic of ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"]) {
      const key: Key = { tonic, scale: "major" };
      const dia = diatonicChords(key, false);
      const chords = [0, 3, 6, 2, 5, 1, 4, 0].map((d) => ({ ...dia[d] }));
      const r = leadSequence(chords, "classical", { keys: keysOf(chords.length, key) });
      const lt = (chroma(tonic) + 11) % 12;
      for (const i of [2, 6]) expect(voiceChord(r[i]).filter((n) => n % 12 === lt).length, `${tonic} ${i}`).toBe(1);
    }
  });

  it("Bass-Oktave: Quartgang ohne Basssprung über eine Oktave (Jazz/Pop)", () => {
    const b = leadSequence(seq("C F Bb Eb Ab Db Gb B E A D G C"), "jazzPop").map((c) => voiceChord(c)[0]);
    const leaps = b.slice(1).map((x, i) => Math.abs(x - b[i]));
    expect(Math.max(...leaps)).toBeLessThanOrEqual(12);
    // höchstens Quinte, wo der Bassbereich es zulässt
    expect(leaps.filter((d) => d > 7).length).toBe(0);
  });

  it("Lage stabil bei Quart-Bassgängen: der Bass wechselt die Oktave, die Oberstimmen driften nicht hoch", () => {
    const meanUpper = (cs: Chord[]) => cs.reduce((s, c) => s + upper(c).reduce((a, n) => a + n, 0) / upper(c).length, 0) / cs.length;
    for (const [style, folge] of [
      ["classical", "C:m7 F:7 Bb:maj7 Eb:maj7 A:m7b5 D:7 G:m G:m"],
      ["classical", "F:7 Bb:7 F:7 F:7 Bb:7 Bb:7 F:7 D:7 G:m7 C:7 F:7 C:7"],
      ["jazzPop", "C F Bb Eb Ab Db Gb B E A D G C"],
    ] as [LeadStyle, string][]) {
      for (const voicing of ["close", "drop2"] as VoicingId[]) {
        const r = leadSequence(seq(folge, { voicing }), style);
        const tops = r.map((c) => upper(c).at(-1)!);
        const label = `${style} ${voicing} ${folge}: ${r.map(names).join(" | ")}`;
        expect(Math.max(...tops), label).toBeLessThanOrEqual(76); // höchstens E5
        expect(meanUpper(r), label).toBeLessThanOrEqual(STYLE_RULES[style].upper.center + 4);
      }
    }
  });

  it("keine Lagen-Drift über zwei Quintfall-Zyklen: die Oberstimmen bleiben um die Bereichsmitte", () => {
    const means = (cs: Chord[]) => cs.map((c) => upper(c).reduce((a, n) => a + n, 0) / upper(c).length);
    const cycle = "C F Bb Eb Ab Db Gb B E A D G";
    for (const folge of [
      `${cycle} ${cycle} C`,
      `${cycle.split(" ").map((x) => `${x}:7`).join(" ")} ${cycle.split(" ").map((x) => `${x}:7`).join(" ")} C:7`,
      "C G D A E B Gb Db Ab Eb Bb F C G D A E B Gb Db Ab Eb Bb F C",
      Array(3).fill("C:m7 F:7 Bb:maj7 Eb:maj7 A:m7b5 D:7 G:m7 G:m7").join(" "),
      Array(2).fill("D:m7 G:7 C:maj7 C:maj7 C:m7 F:7 Bb:maj7 Bb:maj7 Bb:m7 Eb:7 Ab:maj7 Ab:maj7 Ab:m7 Db:7 Gb:maj7 Gb:maj7").join(" "),
    ]) {
      for (const style of ["classical", "jazzPop"] as LeadStyle[]) {
        for (const voicing of ["close", "drop2"] as VoicingId[]) {
          const r = leadSequence(seq(folge, { voicing }), style);
          const m = means(r);
          const center = STYLE_RULES[style].upper.center;
          const label = `${style} ${voicing} ${folge.slice(0, 12)}: ${r.map(names).join(" | ")}`;
          expect(r.length).toBeGreaterThanOrEqual(24);
          // vorher stetig steigend: Ø 59,7 → 75,7 (C4 E4 G4 bis C5 E5 G5)
          expect(Math.max(...m), label).toBeLessThanOrEqual(center + 7);
          expect(Math.min(...m), label).toBeGreaterThanOrEqual(center - 8);
          const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
          expect(avg(m.slice(-12)) - avg(m.slice(0, 12)), label).toBeLessThanOrEqual(4);
        }
      }
    }
  });

  it("Jazz/Pop G/B: der Leitton liegt nicht zusätzlich im Sopran, wo die Anordnung es zulässt", () => {
    for (const next of ["A:m", "C"]) {
      const [r, q] = next.split(":");
      const chords = [makeChord("C", "maj"), makeChord("G", "maj", { inversion: 1 }), makeChord(r, (q ?? "maj") as Quality)];
      const out = leadSequence(chords, "jazzPop", { keys: keysOf(3) });
      expect(upper(out[1]).at(-1)! % 12, out.map(names).join(" | ")).not.toBe(11);
    }
  });
});

function brute(a: number[], b: number[]): number {
  const [sm, lg] = a.length <= b.length ? [a, b] : [b, a];
  let best = Infinity;
  const m = sm.length, n = lg.length;
  const rec = (i: number, j: number, chosen: number[]) => {
    if (i === m) {
      let c = 0; const used = new Set(chosen);
      chosen.forEach((jj, ii) => (c += Math.abs(sm[ii] - lg[jj])));
      for (let k = 0; k < n; k++) if (!used.has(k)) c += Math.min(...sm.map((x) => Math.abs(x - lg[k])));
      best = Math.min(best, c); return;
    }
    for (let jj = j; jj < n; jj++) rec(i + 1, jj + 1, [...chosen, jj]);
  };
  rec(0, 0, []);
  return best;
}
it("monotone Zuordnung der Oberstimmen = Brute Force (3000 Fälle)", () => {
  let s = 1;
  const r = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let t = 0; t < 3000; t++) {
    const na = 2 + Math.floor(r() * 4), nb = 2 + Math.floor(r() * 4);
    const a = Array.from({ length: na }, () => 48 + Math.floor(r() * 30)).sort((x, y) => x - y);
    const b = Array.from({ length: nb }, () => 48 + Math.floor(r() * 30)).sort((x, y) => x - y);
    const m = matchVoices(a, b);
    if (na !== nb) expect(m.cost).toBe(brute(a, b));
    // Paare gültig, aufsteigend
    for (let k = 1; k < m.ia.length; k++) { expect(m.ia[k]).toBeGreaterThan(m.ia[k - 1]); expect(m.ib[k]).toBeGreaterThan(m.ib[k - 1]); }
    expect(m.ia.length).toBe(Math.min(na, nb));
  }
});
