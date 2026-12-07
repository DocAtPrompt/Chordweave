import { describe, expect, it } from "vitest";
import { VOICINGS, type Chord, type Extension, type VoicingId } from "./chords";
import { bassPc } from "./chordTones";
import { leadCandidates, realizeVoices, topChoices } from "./leadCandidates";
import { leadMetrics, leadSequence, leadStep, upperMovement, type LeadWork } from "./leadEngine";
import type { LeadStyle } from "./leadStyles";
import { chroma } from "./notes";
import { buildPalette } from "./palette";
import { KEY_TONICS } from "./scales";
import { timeLimit } from "../testing/timeLimit";
import { voiceLead } from "./voiceLeading";
import { BASS_MIN, voiceChord } from "./voicing";

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const SCALES = ["major", "minor", "dorian", "harmonicMinor", "mixolydian"];
const STYLES: LeadStyle[] = ["classical", "jazzPop"];
const pick = <T,>(rand: () => number, xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

/** Palette einer zufälligen Tonart (Drei- oder Vierklänge). */
function palette(rand: () => number): Chord[] {
  return buildPalette({ tonic: pick(rand, KEY_TONICS), scale: pick(rand, SCALES) }, rand() < 0.5).flatMap((r) =>
    r.entries.map((e) => e.chord),
  );
}

const OPTIONS: Extension[][] = [["9"], ["13"], ["9", "13"], ["b9"], ["11"]];

/** Zufällige Folge mit Handeingriffen (Umkehrung, Slash-Bass, Festgenageltes, Spitzenton, eigene Töne). */
function randomSequence(rand: () => number, style: LeadStyle, voicing?: VoicingId): Chord[] {
  const pal = palette(rand);
  const len = 2 + Math.floor(rand() * 15);
  return Array.from({ length: len }, () => {
    let c: Chord = { ...pick(rand, pal), voicing: voicing ?? pick(rand, VOICINGS) };
    if (rand() < 0.2) c = { ...c, extensions: pick(rand, OPTIONS) };
    if (rand() < 0.2) c = { ...c, inversion: 1 + Math.floor(rand() * 3) };
    if (rand() < 0.08) c = { ...c, bass: pick(rand, ["E", "Bb", "F#", "D"]) };
    if (rand() < 0.1) c = { ...c, split: true, octave: 3 + Math.floor(rand() * 3), rotation: Math.floor(rand() * 3), pinned: true };
    if (rand() < 0.15) {
      const tops = topChoices(c, style);
      c = { ...c, top: pick(rand, tops) };
    }
    if (rand() < 0.04) c = { ...c, customNotes: [48, 60 + Math.floor(rand() * 5), 67 + Math.floor(rand() * 5)] };
    return c;
  });
}

const relOf = (c: Chord, n: number) => (((n - chroma(c.root)) % 12) + 12) % 12;

describe("Stimmführung – Fuzz über Palettenakkorde × Tonarten × Voicings × Stile", () => {
  it("Bass unverändert, Lage im Bereich, Festgenageltes unverändert, Spitzenton eingehalten, deterministisch", () => {
    const rand = mulberry(6_17);
    let checked = 0;
    for (let n = 0; n < 400; n++) {
      const style = pick(rand, STYLES);
      const chords = randomSequence(rand, style);
      const r = leadSequence(chords, style);
      expect(leadSequence(chords, style)).toEqual(r);
      r.forEach((c, i) => {
        const input = chords[i];
        if (input.pinned || input.customNotes?.length) {
          expect(c).toBe(input);
          return;
        }
        checked++;
        // nichts außer Lage/Anordnung/Bass-Oktave geändert
        for (const f of ["root", "quality", "inversion", "bass", "voicing", "top"] as const) expect(c[f]).toEqual(input[f]);
        expect(c.extensions).toEqual(input.extensions);
        expect(c.split).toBe(true);
        // Bass = Tonklasse der Nutzerwahl, unter den Oberstimmen
        const notes = voiceChord(c);
        expect(notes[0] % 12).toBe(bassPc(input));
        const upper = notes.slice(1);
        for (let k = 1; k < upper.length; k++) expect(upper[k]).toBeGreaterThan(upper[k - 1]);
        // an der Untergrenze (BASS_MIN) darf der Bass den tiefsten Oberstimmen-Ton erreichen (Weit sehr tief), nie darüber
        expect(notes[0]).toBeLessThanOrEqual(upper[0]);
        if (notes[0] >= BASS_MIN + 12) expect(upper[0] - notes[0]).toBeGreaterThanOrEqual(12);
        // Lage: die geringste Bereichsverletzung, die der Akkord zulässt (meist 0)
        const best = Math.min(...leadCandidates(input, style).map((x) => x.rangeViolation));
        expect(realizeVoices(c, style).rangeViolation).toBe(best);
        // Spitzenton
        if (input.top !== undefined) expect(relOf(c, upper[upper.length - 1])).toBe(input.top);
      });
    }
    expect(checked).toBeGreaterThan(2000);
  }, 60_000);

  it("Einzelschritt: Bass unverändert, Lage im Bereich, Festgenageltes unverändert", () => {
    const rand = mulberry(42);
    for (let n = 0; n < 300; n++) {
      const style = pick(rand, STYLES);
      const [a, b] = randomSequence(rand, style);
      if (!b) continue;
      const r = leadStep(a, b, style);
      if (b.pinned || b.customNotes?.length) {
        expect(r).toBe(b);
        continue;
      }
      expect(voiceChord(r)[0] % 12).toBe(bassPc(b));
      expect(realizeVoices(r, style).rangeViolation).toBe(Math.min(...leadCandidates(b, style).map((x) => x.rangeViolation)));
    }
  });

  it("keine Stimmüberschneidungen bei Eng/Drop/Shell in Jazz/Pop (ohne Handeingriffe)", () => {
    const rand = mulberry(5);
    let overlaps = 0;
    let bassOverlaps = 0;
    let changes = 0;
    for (let n = 0; n < 200; n++) {
      const voicing = pick(rand, ["close", "drop2", "drop3", "shell"] as VoicingId[]);
      const chords = randomSequence(rand, "jazzPop", voicing).map((c) => ({ ...c, pinned: undefined, customNotes: undefined, top: undefined }));
      const m = leadMetrics(leadSequence(chords, "jazzPop"), "jazzPop");
      overlaps += m.violations.filter((v) => v.kind === "overlap").length;
      bassOverlaps += m.violations.filter((v) => v.kind === "overlap" && v.voices?.[0] === 0).length;
      changes += m.changes;
    }
    // Shell-Voicings mit dem Grundton in den Oberstimmen springen im Quintfall gelegentlich (Grundton wandert).
    // Weil der Bass der Oktave des vorigen Basstons folgt, wählen die Oberstimmen etwas seltener frei: gemessen
    // 17 von 1686 Wechseln (1,01 %, keine mit dem Bass); Grenze 1,25 %. Mit stärker gewichteten Spitzenton-Sprüngen
    // und Überschneidung im Jazz 10 statt 6 wieder 17 von 1686.
    expect(bassOverlaps).toBe(0);
    expect(overlaps / changes).toBeLessThan(0.0125);
  });
});

/**
 * Regressionsmaß: Bewegung der Oberstimmen der neuen Führung gegen die alte `voiceLead`-Kette bei
 * gleichem Bass – die alte Kette dreht das ganze Voicing (Umkehrung = Anordnung), ihre Töne gelten als Oberstimmen,
 * der Bass liegt getrennt darunter.
 *
 * Ausnahmen (begründet, nur im Mittel bzw. gar nicht geprüft):
 * - Rootless/Quarten/Weit: nur Oktavlagen; der Bereich der neuen Führung ist enger (Lage stabil, Grundregel 8), die
 *   alte Kette durfte 45–84 nutzen → einzelne Folgen bewegen sich mehr.
 * - Klassisch mit Drop 2/Drop 3: vier Oberstimmen im Block ohne Parallelen zu führen kostet Bewegung (Gegenbewegung
 *   statt Parallelverschiebung) – regelgerecht, also bewusst „schlechter“ in der reinen Bewegung (nicht geprüft).
 * - Klassisch allgemein nur im Mittel: Parallelen zwischen allen Stimmen und die Leitton-/Septimenregeln erzwingen in
 *   einzelnen Folgen Umwege (Shell bis × 3,7, gemessen), im Mittel ist die Bewegung deutlich kleiner.
 * - Je Folge darf die neue Führung bis 75 % mehr Bewegung haben (Sprung-, Parallelen- und Lagenregeln wiegen mehr
 *   als ein Halbton), im Mittel nie mehr. Schlechtester Fall (Drop 3, Seed 105): C – C♯° – F7(11) – Em13; Drop 3 mit
 *   Option spannt über zweieinhalb Oktaven, die alte Kette legte F7(11) ab E♭3 (unter dem Bereich der neuen Führung),
 *   die neue muss es höher und danach Em13 wieder tief setzen (× 1,6).
 */
describe("Regressionsmaß: Bewegung nie schlechter als die alte Kette", () => {
  function compare(style: LeadStyle, voicing: VoicingId, seed: number) {
    const rand = mulberry(seed);
    let oldSum = 0;
    let newSum = 0;
    let worstRatio = 0;
    for (let n = 0; n < 80; n++) {
      const chords = randomSequence(rand, style, voicing).map((c) => ({
        ...c, pinned: undefined, customNotes: undefined, top: undefined, bass: undefined, inversion: 0, split: undefined, rotation: undefined,
      }));
      let prev: number[] = [];
      const old = chords.map((c) => {
        const v = prev.length ? voiceLead(prev, c) : c;
        prev = voiceChord(v);
        return prev;
      });
      const neu = leadSequence(chords, style).map((c) => realizeVoices(c, style).upper);
      let om = 0;
      let nm = 0;
      for (let i = 1; i < chords.length; i++) {
        om += upperMovement(old[i - 1], old[i]);
        nm += upperMovement(neu[i - 1], neu[i]);
      }
      oldSum += om / (chords.length - 1);
      newSum += nm / (chords.length - 1);
      worstRatio = Math.max(worstRatio, (nm + 1) / (om + 1));
    }
    return { old: oldSum / 80, neu: newSum / 80, worstRatio };
  }
  for (const [style, voicing, perSequence] of [
    ["jazzPop", "close", true], ["jazzPop", "drop2", true], ["jazzPop", "drop3", true], ["jazzPop", "shell", true],
    ["jazzPop", "rootlessB", false], ["classical", "close", false], ["classical", "shell", false], ["classical", "rootlessB", false],
  ] as [LeadStyle, VoicingId, boolean][]) {
    it(`${style} · ${voicing}: im Mittel nie mehr Bewegung${perSequence ? ", je Folge ≤ 1,75 ×" : ""}`, () => {
      const r = compare(style, voicing, 100 + voicing.length);
      console.log(`Regression ${style} ${voicing}: alt ${r.old.toFixed(2)}, neu ${r.neu.toFixed(2)}, schlechteste Folge × ${r.worstRatio.toFixed(2)}`);
      expect(r.neu).toBeLessThanOrEqual(r.old);
      if (perSequence) expect(r.worstRatio).toBeLessThanOrEqual(1.75);
    });
  }
});

describe("Laufzeit", () => {
  // Muster wie fretboard/find.test.ts: aufwärmen, je Fall messen, großzügige Grenzen. Gemessen (2026-10-17, allein):
  // Einzelschritt Median ≈ 0,02 ms, langsamster ≈ 0,1 ms; Folge 512 Akkorde 12–35 ms (Drop 2), Klassisch + Eng mit
  // Vierklängen 81–89 ms (vierstimmiger Satz). Unter Last (alle Testdateien parallel, Load ≈ 80–120) einzelne
  // Einzelmessungen bis ≈ 15 ms bzw. Mediane über 512 Akkorde bis ≈ 960 ms – Last trifft selten
  // alle Wiederholungen eines Falls, deshalb je Fall das Minimum (Einzelschritt aus 3, Folge aus 5 Läufen). Eine echte
  // Regression ab etwa Faktor 10 ist in allen Wiederholungen langsam und fällt auf; das deterministische Arbeitsmaß
  // (Kandidaten, bewertete Wechsel) fängt algorithmische Regressionen ganz ohne Uhr.
  it("Einzelschritt (Einfügen/Live): Minimum aus 3 je Fall – Median < 1 ms, 99 % < 2 ms, jeder Fall < 5 ms", () => {
    const rand = mulberry(9);
    for (let i = 0; i < 200; i++) {
      const style = pick(rand, STYLES);
      const [a, b] = randomSequence(rand, style);
      if (b) leadStep(a, b, style);
    }
    const times: number[] = [];
    for (let i = 0; i < 400; i++) {
      const style = pick(rand, STYLES);
      const [a, b] = randomSequence(rand, style);
      if (!b) continue;
      let best = Infinity;
      for (let r = 0; r < 3; r++) {
        const t0 = performance.now();
        leadStep(a, b, style);
        best = Math.min(best, performance.now() - t0);
      }
      times.push(best);
    }
    times.sort((x, y) => x - y);
    const median = times[Math.floor(times.length / 2)];
    const p99 = times[Math.floor(times.length * 0.99)];
    const worst = times[times.length - 1];
    console.log(`leadStep (Minimum aus 3): Median ${median.toFixed(3)} ms, 99 % ${p99.toFixed(2)} ms, langsamster Fall ${worst.toFixed(2)} ms (${times.length} Fälle)`);
    expect(median).toBeLessThan(timeLimit(1));
    expect(p99).toBeLessThan(timeLimit(2));
    expect(worst).toBeLessThan(timeLimit(5));
  }, 60_000);

  it("„Neu führen“ über 512 Akkorde: Minimum aus 5 Läufen < 400 ms je Stil und Voicing (Ziel < 200 ms), Arbeitsmaß fest", () => {
    const rand = mulberry(11);
    for (const style of STYLES) {
      for (const voicing of ["close", "drop2"] as VoicingId[]) {
        const pal = palette(rand);
        const chords: Chord[] = Array.from({ length: 512 }, () => ({
          ...pick(rand, pal), voicing, extensions: rand() < 0.3 ? pick(rand, OPTIONS) : [],
        }));
        const work: LeadWork = { candidates: 0, transitions: 0 };
        leadSequence(chords, style, { work });
        const times: number[] = [];
        for (let k = 0; k < 5; k++) {
          const t0 = performance.now();
          leadSequence(chords, style);
          times.push(performance.now() - t0);
        }
        times.sort((x, y) => x - y);
        const limit = WORK_LIMITS[`${style} ${voicing}`];
        console.log(
          `leadSequence 512 ${style} ${voicing}: Minimum ${times[0].toFixed(1)} ms, Median ${times[2].toFixed(1)} ms ` +
            `(Ziel < 200 ms; ${times.map((t) => t.toFixed(0)).join("/")}); Arbeitsmaß ${work.candidates} Kandidaten, ` +
            `${work.transitions} Wechsel (Grenze ${limit.candidates}/${limit.transitions})`,
        );
        expect(times[0]).toBeLessThan(timeLimit(400));
        expect(work.candidates).toBeLessThanOrEqual(limit.candidates);
        expect(work.transitions).toBeLessThanOrEqual(limit.transitions);
      }
    }
  }, 120_000);
});

/**
 * Arbeitsmaß der festen 512er-Folgen oben (Seed 11), gemessen beim Einführen des Arbeitsmaßes (Kandidaten /
 * bewertete Wechsel): Klassisch Eng 7680 / 56 967, Klassisch Drop 2 3159 / 12 267, Jazz/Pop Eng 3824 / 18 264,
 * Jazz/Pop Drop 2 3132 / 13 277 (ohne den Abbruch der Suche wären es bei Klassisch Eng gut doppelt so viele Wechsel).
 * Grenze × 1,5 – eine Kandidatenzahl oder Suche, die deutlich mehr rechnet, fällt ohne Uhr auf; wer die Engine bewusst
 * ändert, misst neu und passt die Werte mit Begründung an.
 */
const WORK_LIMITS: Record<string, LeadWork> = {
  "classical close": { candidates: 11_520, transitions: 85_450 },
  "classical drop2": { candidates: 4_739, transitions: 18_400 },
  "jazzPop close": { candidates: 5_736, transitions: 27_396 },
  "jazzPop drop2": { candidates: 4_698, transitions: 19_916 },
};

/**
 * Regressionsmaß Kennzahl 2: Sprünge des Spitzentons (> Ganzton) der neuen Führung gegen die alte Kette
 * bei gleichem Bass (wie oben), Anteil an allen Wechseln über 120 Zufallsfolgen.
 *
 * Grenzen mit Luft über dem Messwert (mit Drift-Strafe `driftFar`; Faktor neu/alt): Jazz/Pop Eng 0,59, Drop 2 0,74,
 * Drop 3 0,84, Shell 0,32; Klassisch Eng 0,34, Shell 0,39 → Grenze 1 (nie häufiger als die alte Kette).
 * Ausnahmen (begründet): Klassisch mit Drop 2 und Drop 3 – vier Oberstimmen über zwei bis zweieinhalb Oktaven ohne
 * Parallelen zwischen allen Stimmen zu führen, verlangt Gegenbewegung; der Spitzenton springt dabei öfter als in der
 * alten Kette, die Parallelen in Kauf nahm. Gemessen Drop 2 21,9 % gegen 21,9 % (Faktor 1,00; schwankt mit den
 * Gewichten um die Grenze 1), Drop 3 23,3 % gegen 19,8 % (1,18; mit früheren Gewichten bei anderen Folgen gemessen
 * ≈ 8 % gegen ≈ 3 %).
 * Geprüft: Drop 2 höchstens 1,1 ×, Drop 3 höchstens 1,5 × die alte Kette.
 */
describe("Regressionsmaß: Sprünge des Spitzentons nie häufiger als in der alten Kette", () => {
  function leaps(style: LeadStyle, voicing: VoicingId, seed: number) {
    const rand = mulberry(seed);
    let oldLeaps = 0;
    let newLeaps = 0;
    let changes = 0;
    for (let n = 0; n < 120; n++) {
      const chords = randomSequence(rand, style, voicing).map((c) => ({
        ...c, pinned: undefined, customNotes: undefined, top: undefined, bass: undefined, inversion: 0, split: undefined, rotation: undefined,
      }));
      let prev: number[] = [];
      const old = chords.map((c) => {
        const v = prev.length ? voiceLead(prev, c) : c;
        prev = voiceChord(v);
        return prev;
      });
      const neu = leadSequence(chords, style).map((c) => realizeVoices(c, style).upper);
      for (let i = 1; i < chords.length; i++) {
        if (Math.abs(old[i].at(-1)! - old[i - 1].at(-1)!) > 2) oldLeaps++;
        if (Math.abs(neu[i].at(-1)! - neu[i - 1].at(-1)!) > 2) newLeaps++;
        changes++;
      }
    }
    return { old: oldLeaps / changes, neu: newLeaps / changes };
  }
  for (const [style, voicing, factor] of [
    ["jazzPop", "close", 1], ["jazzPop", "drop2", 1], ["jazzPop", "drop3", 1], ["jazzPop", "shell", 1],
    ["classical", "close", 1], ["classical", "drop2", 1.1], ["classical", "shell", 1], ["classical", "drop3", 1.5],
  ] as [LeadStyle, VoicingId, number][]) {
    it(`${style} · ${voicing}: Sprünge des Spitzentons ≤ ${factor === 1 ? "alte Kette" : `${factor} × alte Kette`}`, () => {
      const r = leaps(style, voicing, 300 + voicing.length);
      console.log(`Spitzenton ${style} ${voicing}: alt ${(r.old * 100).toFixed(1)} %, neu ${(r.neu * 100).toFixed(1)} %`);
      expect(r.neu).toBeLessThanOrEqual(r.old * factor);
    });
  }
});

/**
 * Einzelschritt (Palette, Zirkel, Vorschläge, Tastatur-Spiel, Pads) über klare Palettenfolgen
 * (ohne Handeingriffe), Jazz/Pop. Ein Bass-Sprung über eine Quinte ist nur zulässig, wo der Bereich keinen Basston
 * innerhalb einer Quinte hergibt (harte Grenze, z. B. C♯3 → F2, weil F3 über dem Bass-Bereich liegt) oder die Oberstimmen
 * ihn verlangen (Mindestabstand zum Bass bei Lage-Vorrang; dann ohne Gegenoktave/-quinte in den Außenstimmen) –
 * nie, um einer Außenstimmen-Parallele per Gegenbewegung auszuweichen (C G Am F: G2 → A1).
 *
 * Gemessen (300 Folgen je Voicing, Seed 42; vorher → nachher, `antiParallelOuter` in Jazz/Pop 0 → 12): Bass-Sprünge
 * > Quinte je Wechsel Eng 2,52 → 2,33 %, Drop 2 3,44 → 3,29 %, Shell 2,71 → 2,28 %; davon mit Gegenoktave/-quinte in
 * den Außenstimmen (der vermiedene Ausweichweg) 6 / 8 / 12 → 0 (mit Gewicht 6 blieb in Drop 2 einer); davon mit einem
 * Basston innerhalb einer Quinte (nicht an der Bereichsgrenze; die übrigen verlangen die Oberstimmen über den
 * Mindestabstand) 17 / 45 / 17 → 11 / 39 / 5 von 2064 Wechseln – Grenze als Regressionsmaß 1 % (Drop 2: 2,5 %; dort
 * spannen die Oberstimmen über zwei Oktaven). Ein Oktavsprung kommt vorher wie nachher nie vor.
 */
describe("Einzelschritt: kein Bass-Sprung, um einer Außenstimmen-Parallele auszuweichen (Jazz/Pop)", () => {
  const PLAIN_SCALES = ["major", "minor", "dorian", "mixolydian"];
  function plainSequence(rand: () => number, voicing: VoicingId): Chord[] {
    const pal = buildPalette({ tonic: pick(rand, KEY_TONICS), scale: pick(rand, PLAIN_SCALES) }, rand() < 0.5).flatMap((r) =>
      r.entries.map((e) => e.chord),
    );
    const len = 4 + Math.floor(rand() * 9);
    return Array.from({ length: len }, () => ({ ...pick(rand, pal), voicing, split: true as const }));
  }
  // Gegenoktave/-quinte Bass–Spitzenton, unabhängig von den Gewichten (mit Gewicht 0 zählte sie nicht als Verstoß)
  const pcOf = (n: number) => ((n % 12) + 12) % 12;
  function contraryOuter(a: number[], b: number[]): boolean {
    const before = pcOf(a[a.length - 1] - a[0]);
    if ((before !== 0 && before !== 7) || pcOf(b[b.length - 1] - b[0]) !== before) return false;
    const db = Math.sign(b[0] - a[0]);
    const dt = Math.sign(b[b.length - 1] - a[a.length - 1]);
    return db !== 0 && dt !== 0 && db !== dt;
  }
  for (const [voicing, limit] of [["close", 0.01], ["drop2", 0.025], ["shell", 0.01]] as [VoicingId, number][]) {
    it(`${voicing}: Sprung > Quinte nur an der Bereichsgrenze bzw. für die Oberstimmen, nie mit Gegenoktave/-quinte`, () => {
      const rand = mulberry(42);
      let changes = 0;
      let leaps = 0;
      let inside = 0;
      let contrary = 0;
      let octaves = 0;
      for (let n = 0; n < 300; n++) {
        const chords = plainSequence(rand, voicing);
        const led: Chord[] = [];
        for (const c of chords) led.push(leadStep(led.length ? led[led.length - 1] : null, c, "jazzPop"));
        for (let i = 1; i < led.length; i++) {
          changes++;
          const pb = voiceChord(led[i - 1])[0];
          const d = Math.abs(voiceChord(led[i])[0] - pb);
          if (d <= 7) continue;
          leaps++;
          if (d >= 12) octaves++;
          if (contraryOuter(voiceChord(led[i - 1]), voiceChord(led[i]))) contrary++;
          if (leadCandidates(chords[i], "jazzPop").some((c) => Math.abs(c.bass - pb) <= 7)) inside++;
        }
      }
      console.log(
        `Einzelschritt Jazz/Pop ${voicing}: Bass > Quinte ${((100 * leaps) / changes).toFixed(2)} % (${leaps}/${changes}), ` +
          `davon mit Basston innerhalb einer Quinte ${inside}, mit Gegenoktave/-quinte ${contrary}, Oktave ${octaves}`,
      );
      expect(contrary).toBe(0);
      expect(octaves).toBe(0);
      expect(inside / changes).toBeLessThan(limit);
    }, 30_000);
  }
});
