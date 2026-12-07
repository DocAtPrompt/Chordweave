import { describe, expect, it } from "vitest";
import {
  BASS_FLOOR, MIN_OCTAVE, VOICINGS, bassPc, buildPalette, chordTones, chroma, detectChord, leadSequence, makeChord, splitVoices,
  transposeChord, voiceChord, type Chord, type Key, type Quality,
} from "../theory";
import { KEY_TONICS } from "../theory/scales";
import { parseProject, serializeProject } from "../persistence/projectFile";
import { ProjectStore } from "./project.svelte";
import {
  MAX_REJECTED_BASS, addRejected, applyBassSuggestion, arrangeTop, bassSuggestionsOf, leadInserted, migrateChords,
  fixedPadChord, pinOnEdit, playedToSplit, revoiceAt, toSplit, unpinChord, voiceLeadingFromLegacy, withoutLeadFields,
} from "./leading";

const seq = (s: string, extra: Partial<Chord> = {}): Chord[] =>
  s.split(" ").map((t) => {
    const [r, q] = t.split(":");
    return makeChord(r, (q ?? "maj") as Quality, extra);
  });
const top = (c: Chord) => {
  const up = splitVoices(c).upper;
  return ((up[up.length - 1] - chroma(c.root)) % 12 + 12) % 12;
};

describe("Stil und Darstellung", () => {
  it("alter Schalter → Stil: an = Jazz/Pop, aus = Aus", () => {
    expect(voiceLeadingFromLegacy(true)).toBe("jazzPop");
    expect(voiceLeadingFromLegacy(false)).toBe("off");
  });
  it("toSplit setzt nur das Kennzeichen; withoutLeadFields entfernt alle Felder der neuen Darstellung", () => {
    const c = makeChord("C", "7", { inversion: 1 });
    expect(toSplit(c)).toEqual({ ...c, split: true });
    const s = toSplit(c);
    expect(toSplit(s)).toBe(s);
    expect(withoutLeadFields({ ...c, split: true, rotation: 1, upper: [0, 4, 7], bassOctave: 2, top: 4, pinned: true })).toEqual(c);
    expect(withoutLeadFields(c)).toBe(c);
  });
});

describe("eingespielte Akkorde (playedToSplit; Akkordmodell statt eigener Töne)", () => {
  const ups = (c: Chord) => splitVoices(c).upper;
  it("gespielter tiefster Ton = Bass-Stimme in seiner Oktave, Oberstimmen nah an den übrigen Tönen; festgenagelt", () => {
    // C/E gespielt als E4 G4 C5 (Lage der Erkennung)
    const played = makeChord("C", "maj", { inversion: 1, octave: 4 });
    const out = playedToSplit(played);
    expect(out).toMatchObject({ split: true, pinned: true, inversion: 1 });
    expect(out.customNotes).toBeUndefined();
    expect(voiceChord(out)[0]).toBe(64);
    expect(ups(out)[0]).toBeGreaterThan(64);
    expect(ups(out)).toEqual(expect.arrayContaining([67, 72]));
    // Slash-Bass: G2 unter Dm7 – klingt genau wie gespielt
    const slashPlayed = makeChord("D", "m7", { bass: "G", octave: 3 });
    const slash = playedToSplit(slashPlayed);
    expect(voiceChord(slash)).toEqual(voiceChord(slashPlayed));
    expect(slash).toMatchObject({ bass: "G", pinned: true });
    // mit den gespielten Tönen (linke Hand Bass, rechte Hand Akkord)
    const two = playedToSplit(makeChord("C", "maj", { octave: 2 }), [36, 64, 67, 72], "jazzPop");
    expect(voiceChord(two)).toEqual([36, 64, 67, 72]);
  });
  it("Weit/Shell/Drop 2: Bass wie gespielt, Oberstimmen über dem Bass und nah an den gespielten", () => {
    // Drop 2 wie die Erkennung es liefert: tiefster gespielter Ton A2, darüber das Drop-2-Voicing
    const drop2 = makeChord("A", "m7", { octave: 3, voicing: "drop2" });
    for (const [played, notes] of [
      ...(["close", "spread", "shell"] as const).map((voicing) => {
        const c = makeChord("A", "m7", { octave: 3, voicing });
        return [c, voiceChord(c)] as const;
      }),
      [drop2, [45, ...voiceChord(drop2)]] as const,
    ]) {
      const voicing = played.voicing;
      const out = playedToSplit(played, notes);
      expect(out.customNotes, voicing).toBeUndefined();
      expect(voiceChord(out)[0], voicing).toBe(notes[0]);
      const up = ups(out);
      expect(up[0], voicing).toBeGreaterThan(notes[0]);
      for (const n of notes.slice(1)) expect(Math.min(...up.map((u) => Math.abs(u - n))), `${voicing} ${n}`).toBeLessThanOrEqual(2);
    }
  });
  it("vorhandene eigene Töne gelten als gespielte Töne (bearbeitbares Akkordmodell)", () => {
    const c = makeChord("C", "maj", { customNotes: [48, 64, 67] });
    const out = playedToSplit(c);
    expect(out.customNotes).toBeUndefined();
    expect(voiceChord(out)[0]).toBe(48);
    expect(ups(out)).toEqual(expect.arrayContaining([64, 67]));
  });
  it("schon geführte Akkorde (Tastatur-Spiel) bleiben, wie sie klingen, und werden festgenagelt", () => {
    const led = toSplit(makeChord("G", "7", { inversion: 1 }));
    const out = playedToSplit(led);
    expect(voiceChord(out)).toEqual(voiceChord(led));
    expect(out.pinned).toBe(true);
    expect(out.customNotes).toBeUndefined();
  });
});

/** Gespielte Griffe (Prüffälle für „exakt wie gespielt“): Name, Töne (MIDI, aufsteigend). */
export const PLAYED_GRIPS: [string, number[]][] = [
  ["Cmaj7 C3 | H3 E4 G4", [48, 59, 64, 67]],
  ["G/H H2 D3 G3", [47, 50, 55]],
  ["C/E E3 G3 C4", [52, 55, 60]],
  ["C/E E4 G4 C5", [64, 67, 72]],
  ["C13-Shell C2 B♭2 E3 A3", [36, 46, 52, 57]],
  ["Dm9 D2 F3 A3 C4 E4", [38, 53, 57, 60, 64]],
  ["G7 G2 H3 D4 F4", [43, 59, 62, 65]],
  ["Am7 A2 C4 E4 G4", [45, 60, 64, 67]],
  ["Em9 E2 G3 H3 D4 F♯4", [40, 55, 59, 62, 66]],
  ["Fmaj9 F2 A3 C4 E4 G4", [41, 57, 60, 64, 67]],
  ["C C2 + E4 G4 C5", [36, 64, 67, 72]],
];

describe("eingespielte Akkorde klingen exakt wie gespielt", () => {
  for (const [label, notes] of PLAYED_GRIPS) {
    it(label, () => {
      const detected = detectChord(notes)!;
      expect(detected, label).not.toBeNull();
      for (const style of ["classical", "jazzPop", null] as const) {
        const out = playedToSplit(detected, notes, style);
        // nichts ergänzt, verlegt oder weggelassen; tiefster Ton = Bass
        expect(voiceChord(out), `${label} ${style}`).toEqual(notes);
        expect(splitVoices(out).bass, `${label} ${style}`).toBe(notes[0]);
        expect(out.customNotes, `${label} ${style}`).toBeUndefined();
        expect(out).toMatchObject({ split: true, pinned: true, root: detected.root, quality: detected.quality });
      }
    });
  }
  it("ohne gespielte Töne: die Lage der Erkennung bzw. die vorhandenen eigenen Töne, exakt", () => {
    const c = makeChord("C", "maj", { inversion: 1, octave: 4 }); // E4 G4 C5
    expect(voiceChord(playedToSplit(c, undefined, "classical"))).toEqual([64, 67, 72]);
    expect(voiceChord(playedToSplit(makeChord("C", "maj", { customNotes: [48, 64, 67] }), undefined, "jazzPop"))).toEqual([48, 64, 67]);
  });
  it("transponiert klingt er um dieselben Halbtöne verschoben", () => {
    const C: Key = { tonic: "C", scale: "major" };
    const D: Key = { tonic: "D", scale: "major" };
    for (const [label, notes] of PLAYED_GRIPS) {
      const out = playedToSplit(detectChord(notes)!, notes, "jazzPop");
      expect(voiceChord(transposeChord(out, 2, D, C)), label).toEqual(notes.map((n) => n + 2));
    }
  });
});

describe("eingespielte Slash-Akkorde und sehr tiefe Lagen", () => {
  it("Akkordton im Bass (Erkennung: Slash) wird als Umkehrung gespeichert – Klang exakt, Bass-Knöpfe wirken", () => {
    for (const [notes, inversion] of [[[52, 55, 60], 1], [[47, 50, 55], 1], [[43, 48, 52, 58], 2], [[46, 48, 52, 55], 3]] as [number[], number][]) {
      const detected = detectChord(notes)!;
      expect(detected.bass, `${notes}`).toBeDefined();
      for (const style of ["classical", "jazzPop", null] as const) {
        const out = playedToSplit(detected, notes, style);
        expect(voiceChord(out), `${notes} ${style}`).toEqual(notes);
        expect(out.bass, `${notes} ${style}`).toBeUndefined();
        expect(out.inversion, `${notes} ${style}`).toBe(inversion);
      }
    }
    // Slash-Bass, der kein Akkordton ist, bleibt ein Slash
    const slash = playedToSplit(makeChord("D", "m7", { bass: "G" }), [43, 50, 53, 57, 60], "jazzPop");
    expect(slash.bass).toBe("G");
    expect(voiceChord(slash)).toEqual([43, 50, 53, 57, 60]);
  });
  it("Transponieren unter A0: der ganze Akkord eine Oktave höher, nicht nur der Bass", () => {
    const C: Key = { tonic: "C", scale: "major" };
    const notes = [25, 37, 41, 44]; // C♯1 | C♯2 F2 G♯2
    const out = playedToSplit(detectChord(notes)!, notes, "jazzPop");
    expect(voiceChord(out)).toEqual(notes);
    const t = transposeChord(out, -5, { tonic: "Ab", scale: "major" }, C);
    expect(voiceChord(t)).toEqual(notes.map((n) => n + 7));
  });
  it("Fuzz: exakt, Speichern/Laden, Transponieren (alle Stimmen gleich weit; Grenze: Oberstimmen unter Lage 1 des Grundtons)", () => {
    let t = 77;
    const rand = () => {
      t += 0x6d2b79f5;
      let r = Math.imul(t ^ (t >>> 15), t | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
    const R = (n: number) => Math.floor(rand() * n);
    const pick = <T,>(a: readonly T[]) => a[R(a.length)];
    const bad: string[] = [];
    for (let k = 0; k < 1000; k++) {
      const key: Key = { tonic: pick(KEY_TONICS), scale: pick(["major", "minor"] as const) };
      const base0: Chord = { ...pick(buildPalette(key, rand() < 0.5).flatMap((r) => r.entries.map((e) => e.chord))), voicing: pick(VOICINGS) };
      const tones = chordTones(base0);
      const c: Chord = { ...base0, inversion: R(Math.min(3, tones.filter((x) => x.role !== "ext").length)) };
      const root = chroma(c.root);
      const bass = 12 * (2 + R(2)) + bassPc(c);
      const set = new Set<number>();
      const count = 2 + R(5);
      while (set.size < count) set.add(bass + 1 + R(30));
      const ups = [...set].map((x) => {
        const tone = pick(tones);
        let m = x - ((((x - root - tone.rel) % 12) + 12) % 12);
        if (m <= bass) m += 12;
        return m;
      });
      const notes = [bass, ...[...new Set(ups)].sort((a, b) => a - b)];
      // dokumentierte Grenze: Oberstimmen unter Lage 1 des Grundtons (C2 … H2) → nächste Anordnung des Voicings
      if (notes[1] < 12 * (MIN_OCTAVE + 1) + root) continue;
      for (const st of ["jazzPop", "classical", null] as const) {
        const p = playedToSplit(c, notes, st);
        if (voiceChord(p).join() !== notes.join()) bad.push(`exakt ${st} ${notes} → ${voiceChord(p)}`);
        const back = parseProject(serializeProject({ ...new ProjectStore().toData(), items: [{ id: "a", chord: p, beats: 4 }] }));
        if (!back.ok || voiceChord(back.data.items[0].chord!).join() !== voiceChord(p).join()) bad.push(`Laden ${notes}`);
        const semis = R(13) - 6;
        const a = voiceChord(p);
        const b = voiceChord(transposeChord(p, semis, key, key));
        const d = b.map((x, i) => x - a[i]);
        if (b.length !== a.length || new Set(d).size !== 1 || (((d[0] - semis) % 12) + 12) % 12 !== 0 || b[0] < BASS_FLOOR) bad.push(`transp ${semis} ${a} → ${b}`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 30_000);
});

describe("feste Pad-Akkorde exakt wie gespeichert", () => {
  it("C/E (E4 G4 C5) im umgestellten Projekt: Bass E4, Oberstimmen G4 C5 – in allen Stilen", () => {
    const stored = makeChord("C", "maj", { inversion: 1, octave: 4 });
    for (const style of ["classical", "jazzPop", null] as const) {
      expect(voiceChord(fixedPadChord(stored, false, style)), `${style}`).toEqual([64, 67, 72]);
    }
  });
});

describe("Einfügen (leadInserted)", () => {
  it("vom Vorgänger aus geführt, Bass bleibt (Tonklasse), neue Darstellung", () => {
    const prev = leadSequence([toSplit(makeChord("D", "m7"))], "jazzPop")[0];
    const [g, c] = leadInserted(prev, seq("G:7 C:maj7"), null, "jazzPop");
    expect(g.split && c.split).toBe(true);
    expect(bassPc(g)).toBe(7);
    expect(bassPc(c)).toBe(0);
    // Gleich der Engine über die ganze Folge mit dem Vorgänger als Fixpunkt
    const whole = leadSequence([prev, ...seq("G:7 C:maj7").map(toSplit)], "jazzPop", { from: 1, to: 3 });
    expect([g, c]).toEqual(whole.slice(1));
  });
  it("ohne Vorgänger bleibt der erste Akkord, wie er ist (wie die alte Kette)", () => {
    const chords = seq("C F G", { octave: 5 });
    const out = leadInserted(null, chords, null, "classical");
    expect(out[0]).toEqual(toSplit(chords[0]));
    expect(out.slice(1)).toEqual(leadInserted(toSplit(chords[0]), chords.slice(1), null, "classical"));
  });
  it("Nachfolger als Fixpunkt (Reharmonisierung): bleibt unverändert und zählt mit", () => {
    const [prev, next] = leadSequence(seq("C A:m").map(toSplit), "jazzPop");
    const out = leadInserted(prev, seq("D:m7 G:7"), next, "jazzPop");
    expect(out).toHaveLength(2);
    const whole = leadSequence([prev, ...seq("D:m7 G:7").map(toSplit), next], "jazzPop", { from: 1, to: 3 });
    expect(out).toEqual(whole.slice(1, 3));
  });
  it("„Aus“: Lagen bleiben (nur neue Darstellung)", () => {
    const chords = seq("C F", { octave: 6 });
    expect(leadInserted(toSplit(makeChord("G", "maj")), chords, null, null)).toEqual(chords.map(toSplit));
  });
});

describe("Festnageln und Spitzenton", () => {
  it("Inspektor: Umkehrung, Slash-Bass, Lage nageln fest; Voicing, Qualität, Optionen nicht", () => {
    const c = toSplit(makeChord("C", "maj7"));
    expect(pinOnEdit(c, { ...c, inversion: 1 }).pinned).toBe(true);
    expect(pinOnEdit(c, { ...c, bass: "D" }).pinned).toBe(true);
    expect(pinOnEdit(c, { ...c, octave: 3 }).pinned).toBe(true);
    expect(pinOnEdit(c, { ...c, voicing: "drop2" }).pinned).toBeUndefined();
    expect(pinOnEdit(c, { ...c, quality: "7" }).pinned).toBeUndefined();
    expect(pinOnEdit(c, { ...c, extensions: ["9"] }).pinned).toBeUndefined();
    expect(pinOnEdit({ ...c, pinned: true }, { ...c, pinned: true, voicing: "drop2" }).pinned).toBe(true);
  });
  it("Lösen: Spitzenton automatisch, Umkehrung bleibt", () => {
    const c = toSplit(makeChord("C", "maj", { inversion: 1, top: 4, pinned: true }));
    expect(unpinChord(c)).toEqual(toSplit(makeChord("C", "maj", { inversion: 1 })));
    const free = toSplit(makeChord("C", "maj"));
    expect(unpinChord(free)).toBe(free);
  });
  it("revoiceAt: nur der Akkord, Nachbarn bleiben, Festnageln bleibt", () => {
    const chords = leadSequence(seq("C A:m F G").map(toSplit), "jazzPop");
    chords[2] = { ...chords[2], top: 0, pinned: true };
    const out = revoiceAt(chords, 2, "jazzPop");
    expect(out.pinned).toBe(true);
    expect(top(out)).toBe(0);
  });
  it("Spitzenton bei „Aus“: Anordnung mit dem Ton oben, Lage nahe der bisherigen", () => {
    const c = toSplit(makeChord("C", "maj"));
    for (const t of [0, 4, 7]) {
      const out = arrangeTop({ ...c, top: t });
      expect(top(out)).toBe(t);
      const mean = (ns: number[]) => ns.reduce((s, n) => s + n, 0) / ns.length;
      expect(Math.abs(mean(splitVoices(out).upper) - mean(splitVoices(c).upper))).toBeLessThanOrEqual(6);
    }
  });
});

describe("Umstellung alter Projekte (migrateChords)", () => {
  it("Umkehrungen → Grund, Slash-Bässe bleiben, eigene Töne bleiben, neue Darstellung, neu geführt", () => {
    const old = [
      makeChord("C", "maj", { inversion: 2, octave: 3 }),
      makeChord("A", "m7", { inversion: 1 }),
      makeChord("F", "maj", { bass: "G" }),
      makeChord("G", "7", { customNotes: [43, 59, 65] }),
    ];
    const out = migrateChords(old, "jazzPop");
    expect(out.map((c) => c.split)).toEqual([true, true, true, true]);
    expect(out.map((c) => c.inversion)).toEqual([0, 0, 0, 0]);
    expect(out[2].bass).toBe("G");
    expect(voiceChord(out[3])).toEqual([43, 59, 65]);
    expect(out.map(bassPc)).toEqual([0, 9, 7, 7]);
    // „Aus“: Lagen bleiben
    expect(migrateChords(old, null)[0]).toMatchObject({ octave: 3, inversion: 0, split: true });
  });
});

describe("Bass-Vorschläge", () => {
  it("nur mit Stil", () => {
    expect(bassSuggestionsOf(seq("C G A:m").map(toSplit), null, [])).toEqual([]);
    expect(bassSuggestionsOf(seq("C G A:m").map(toSplit), "jazzPop", [])).toHaveLength(1);
  });
  it("Übernehmen: Umkehrung gesetzt, festgenagelt, Bass = Terz, Basslinie in echter Tonhöhe stufenweise", () => {
    const chords = leadSequence(seq("C G A:m").map(toSplit), "jazzPop");
    const [s] = bassSuggestionsOf(chords, "jazzPop", []);
    const all = applyBassSuggestion(chords, s, "jazzPop")!;
    const out = all[1];
    expect(out).toMatchObject({ inversion: 1, pinned: true, split: true });
    expect(bassPc(out)).toBe(11);
    expect(splitVoices(out).bass).toBeLessThan(splitVoices(out).upper[0]);
    expect(all.map((c) => voiceChord(c)[0])).toEqual([48, 47, 45]);
    expect(all[0].pinned ?? false).toBe(false);
  });

  it("Übernehmen führt die freien Nachbarn mit: C G Am F per Einzelschritt mit Am auf A1 → C3 – B2 – A2", () => {
    // Am als Fixpunkt auf A1 (so legte es ein Einzelschritt, der dem Bass einen Oktavsprung erlaubte): ohne Mitführen
    // C3 → B1 → A1 (Sprung abwärts)
    const chords = [...leadSequence(seq("C G").map(toSplit), "jazzPop"), { ...toSplit(seq("A:m")[0]), bassOctave: 1 }, { ...toSplit(seq("F")[0]), bassOctave: 2 }];
    expect(chords.map((c) => voiceChord(c)[0])).toEqual([48, 43, 33, 41]);
    const [s] = bassSuggestionsOf(chords, "jazzPop", []);
    expect(s.index).toBe(1);
    const all = applyBassSuggestion(chords, s, "jazzPop")!;
    expect(all.map((c) => voiceChord(c)[0]).slice(0, 3)).toEqual([48, 47, 45]);
    // Vorgänger C3 und Nachfolger A1 festgenagelt: B2 – A1 bzw. C3 – B1 ist nicht stufenweise → kein Vorschlag
    const pinnedNext = chords.map((c, i): Chord => (i === 0 || i === 2 ? { ...c, pinned: true } : c));
    expect(bassSuggestionsOf(pinnedNext, "jazzPop", [])).toEqual([]);
    expect(applyBassSuggestion(pinnedNext, s, "jazzPop")).toBeNull();
  });

  it("Zufallsfolgen in beiden Stilen: jeder gezeigte Vorschlag klingt nach dem Übernehmen stufenweise wie beschrieben", () => {
    // Gemessen ohne Mitführen (300 Folgen, Vorschlag übernommen, Nachbarn als Fixpunkte): ≈ 18–20 % der Vorschläge mit
    // einem versprochenen Schritt > 2 Halbtöne (Jazz/Pop 99/492 bzw. 90/492, Klassisch 89/473 bzw. 85/473).
    let rand = 7;
    const R = () => ((rand = (rand * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(R() * xs.length)];
    const pcOf = (n: number) => ((n % 12) + 12) % 12;
    const stepOf = (a: number, b: number) => { const d = pcOf(b - a); return d > 6 ? d - 12 : d; };
    let shown = 0;
    let mid = 0;
    for (const style of ["jazzPop", "classical"] as const) {
      for (let k = 0; k < 300; k++) {
        const pal = buildPalette({ tonic: pick(KEY_TONICS), scale: pick(["major", "minor", "dorian", "mixolydian"]) }, R() < 0.5)
          .flatMap((r) => r.entries.map((e) => e.chord));
        const voicing = pick(["close", "drop2", "shell"] as const);
        const raw = Array.from({ length: 4 + Math.floor(R() * 9) }, () => toSplit({ ...pick(pal), voicing }));
        // geführt per Einzelschritt oder als Folge; einzelne Akkorde festgenagelt bzw. mit eigenen Tönen
        let led = R() < 0.5 ? leadSequence(raw, style) : raw.reduce<Chord[]>((acc, c) => [...acc, acc.length ? leadSequence([acc[acc.length - 1], c], style, { from: 1 })[1] : c], []);
        led = led.map((c) => (R() < 0.1 ? { ...c, pinned: true } : R() < 0.03 ? { ...c, customNotes: voiceChord(c) } : c));
        for (const whole of [false, true]) {
          for (const s of bassSuggestionsOf(led, style, [])) {
            shown++;
            const out = applyBassSuggestion(led, s, style, undefined, whole);
            expect(out, `${style} ${s.index}`).not.toBeNull();
            const b = out!.map((c) => voiceChord(c)[0]);
            const i = s.index;
            const t1 = stepOf(chroma(s.after[0]), chroma(s.after[1]));
            const t2 = stepOf(chroma(s.after[1]), chroma(s.after[2]));
            expect([b[i] - b[i - 1], b[i + 1] - b[i]], `${style} ${s.after.join("–")}`).toEqual([t1, t2]);
            expect(Math.max(Math.abs(t1), Math.abs(t2))).toBeLessThanOrEqual(2);
            expect(pcOf(b[i])).toBe(chroma(s.after[1]));
            expect(out![i]).toMatchObject({ inversion: s.inversion, pinned: true });
            // Festgenageltes und eigene Töne bleiben; ohne Nachführen auch alles außerhalb der Nachbarn
            out!.forEach((c, j) => {
              if (j !== i && (led[j].pinned || led[j].customNotes?.length)) expect(c).toEqual(led[j]);
              if (!whole && Math.abs(j - i) > 1) expect(c).toEqual(led[j]);
              // ohne Nachführen geht ein Nachbar nur mit, wenn sein Bass nicht schon passt
              if (!whole && Math.abs(j - i) === 1 && b[j] === voiceChord(led[j])[0]) expect(c).toBe(led[j]);
            });
            const sound = (c: Chord) => voiceChord(c).join(" ");
            if (sound(out![i - 1]) !== sound(led[i - 1]) || sound(out![i + 1]) !== sound(led[i + 1])) mid++;
          }
        }
      }
    }
    console.log(`Bass-Vorschläge übernommen: ${shown}, davon mit mitgeführtem Nachbarn ${mid}`);
    expect(shown).toBeGreaterThan(300);
  }, 60_000);

  it("Ablehnungen: doppelte entfallen, höchstens MAX_REJECTED_BASS (die ältesten fallen weg)", () => {
    expect(addRejected(["a", "b"], "a")).toEqual(["b", "a"]);
    const many = Array.from({ length: MAX_REJECTED_BASS }, (_, i) => `k${i}`);
    const next = addRejected(many, "neu");
    expect(next).toHaveLength(MAX_REJECTED_BASS);
    expect(next[0]).toBe("k1");
    expect(next.at(-1)).toBe("neu");
  });
});

describe("Transponieren in der neuen Darstellung", () => {
  const C: Key = { tonic: "C", scale: "major" };
  const D: Key = { tonic: "D", scale: "major" };
  it("Bass-Oktave wandert mit (gleicher Abstand), Spitzenton, Satz, Anordnung und Festnageln bleiben", () => {
    const [a] = leadSequence([toSplit(makeChord("C", "maj"))], "classical");
    const c: Chord = { ...a, top: 4, pinned: true, bassOctave: 2 };
    for (const semis of [-6, -5, -2, 1, 2, 5, 6]) {
      const key = semis === 2 ? D : C;
      const t = transposeChord(c, semis, key, C);
      const before = voiceChord(c);
      const after = voiceChord(t);
      expect(after.map((n, i) => n - before[i]), `${semis}`).toEqual(after.map(() => after[0] - before[0]));
      expect(after[0] - before[0]).toBe(semis);
      expect(t).toMatchObject({ top: 4, pinned: true, split: true });
      expect(t.upper).toEqual(c.upper);
    }
  });
});

describe("feste Pad-Akkorde", () => {
  it("feste Pad-Akkorde: in der neuen Darstellung mit getrenntem Bass in der gespeicherten Lage (tiefster Ton = Bass)", () => {
    const stored = makeChord("C", "maj", { inversion: 1, octave: 4 }); // E4 G4 C5
    const out = fixedPadChord(stored, false, "jazzPop");
    expect(out.split).toBe(true);
    expect(voiceChord(out)[0]).toBe(64);
    expect(voiceChord(out).slice(1)).toEqual(expect.arrayContaining([67, 72]));
    // alte Darstellung und schon geführte Akkorde: wie gespeichert
    expect(fixedPadChord(stored, true, "jazzPop")).toEqual(stored);
    const led = { ...makeChord("F", "maj"), split: true as const, octave: 5 };
    expect(fixedPadChord(led, false, "jazzPop")).toEqual(led);
  });
});
