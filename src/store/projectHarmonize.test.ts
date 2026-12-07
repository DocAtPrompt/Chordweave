import { describe, expect, it } from "vitest";
import { chordKey, makeChord, voiceChord, type Key } from "../theory";
import { TEST_MELODIES, parseMelody } from "../testing/melodies";
import { ProjectStore, defaultProjectData } from "./project.svelte";
import { absoluteNotes, distributeNotes, soundingMelody } from "./melody";
import { keyAt, startBeats, type TimelineItem } from "./progression";
import { revoiceSlots } from "./leading";
import { previewSlice } from "./harmonize";
import { HARMONY_VARIANTS } from "../theory";

const C: Key = { tonic: "C", scale: "major" };
const melody = (id: string) => TEST_MELODIES.find((m) => m.id === id)!;

/** Projekt mit N.C.-Takten und der Test-Melodie (ab Takt `at`), davor bzw. danach Akkorde. */
function store(id: string, opts: { key?: Key; before?: string[]; after?: string[]; auto?: boolean; repeat?: number } = {}): ProjectStore {
  const m = melody(id);
  const once = parseMelody(m.text, m.meter);
  const len = Math.ceil(once.reduce((e, x) => Math.max(e, x.start + x.beats), 0) / 4 - 1e-9) * 4;
  const notes = Array.from({ length: opts.repeat ?? 1 }, (_, r) => once.map((n) => ({ ...n, start: n.start + r * len }))).flat();
  const bars = (len / 4) * (opts.repeat ?? 1);
  const before = (opts.before ?? []).map((r, i): TimelineItem => ({ id: `b${i}`, chord: makeChord(r, "maj", { split: true }), beats: 4 }));
  const after = (opts.after ?? []).map((r, i): TimelineItem => ({ id: `a${i}`, chord: makeChord(r, "maj", { split: true }), beats: 4 }));
  const ncs = Array.from({ length: bars }, (_, i): TimelineItem => ({ id: `nc${i}`, chord: null, beats: 4 }));
  const shift = before.length * 4;
  const items = distributeNotes([...before, ...ncs, ...after], notes.map((x) => ({ ...x, start: x.start + shift })));
  const p = new ProjectStore({ ...defaultProjectData(), key: opts.key ?? m.key, items, autoRevoice: !!opts.auto });
  return p;
}
const symbols = (p: ProjectStore) => p.items.map((i) => (i.chord ? chordKey(i.chord) : "nc"));

/** Akkorde, deren Spitzenton nicht unter dem tiefsten Melodieton liegt, der während des Akkords klingt. */
function above(p: ProjectStore): number {
  const notes = soundingMelody(p.items);
  const starts = startBeats(p.items);
  return p.items.filter((it, i) => {
    if (!it.chord) return false;
    const inside = notes.filter((x) => x.start < starts[i] + it.beats && x.start + x.beats > starts[i]);
    return inside.length > 0 && voiceChord(it.chord).at(-1)! >= Math.min(...inside.map((x) => x.pitch));
  }).length;
}

describe("Harmonisieren im Store", () => {
  it("Bereich ohne Auswahl = Strecke der Melodie; Übernehmen ist ein Verlaufsschritt und wählt den neuen Bereich", () => {
    const p = store("01-entchen", { before: ["G"], after: ["G"] });
    expect(p.harmonizeRange).toEqual({ from: 1, to: 10 });
    const plan = p.harmonizePlan({ variant: "plain", rhythm: "bar" })!;
    const notes = absoluteNotes(p.items);
    expect(p.applyHarmonize(plan)).toBe(true);
    expect(symbols(p).slice(1, 11)).toEqual(plan.chords.map((c) => chordKey(c.chord)));
    expect(symbols(p)[0]).toBe("G|maj||");
    expect(absoluteNotes(p.items)).toEqual(notes);
    expect(p.selectionRange).toEqual({ from: 1, to: 10 });
    p.undo();
    expect(symbols(p).slice(1, 11).every((s) => s === "nc")).toBe(true);
  });

  it("Vorschau = Ergebnis: übernommen wird genau der Plan (auch mit „automatisch nachführen“)", () => {
    const p = store("02-ode", { auto: true });
    const plan = p.harmonizePlan({ variant: "jazz", rhythm: "bar" })!;
    p.applyHarmonize(plan);
    expect(p.items.map((i) => i.chord && voiceChord(i.chord))).toEqual(plan.items.map((i) => i.chord && voiceChord(i.chord)));
  });

  it("ein veralteter Plan wird abgelehnt", () => {
    const p = store("01-entchen");
    const plan = p.harmonizePlan({ variant: "plain", rhythm: "bar" })!;
    p.insertAt(0, makeChord("C", "maj"), 4);
    expect(p.applyHarmonize(plan)).toBe(false);
  });
});

describe("Festgenagelte Akkorde behalten", () => {
  it("an: der festgenagelte Akkord bleibt und teilt den Bereich; aus: er wird ersetzt", () => {
    const p = store("01-entchen");
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    p.setInversion(p.items[4].id, 1);
    const pinned = JSON.stringify(p.items[4].chord);
    p.select(null);
    const keep = p.harmonizePlan({ variant: "jazz", rhythm: "bar", keepPinned: true })!;
    expect(JSON.stringify(keep.items[4].chord)).toBe(pinned);
    expect(keep.chords.length).toBe(9);
    const all = p.harmonizePlan({ variant: "jazz", rhythm: "bar", keepPinned: false })!;
    expect(all.chords.length).toBe(10);
    expect(all.items[4].chord!.pinned).toBeFalsy();
  });
});

describe("Tonart-Hinweis", () => {
  it("ganzer Abschnitt: neu deuten (Anfangstonart), danach kein Hinweis mehr", () => {
    const p = store("07-pophook", { key: C });
    expect(p.keyHint).toMatchObject({ key: { tonic: "A", scale: "minor" }, from: 0, to: 7, partial: false });
    expect(p.acceptKeyHint(p.keyHint!)).toBe(true);
    expect(p.key).toEqual({ tonic: "A", scale: "minor" });
    expect(p.items.some((i) => i.key)).toBe(false);
    expect(p.keyHint).toBeNull();
  });

  it("Teil eines Abschnitts: Tonartwechsel am Bereich mit Rückkehr danach", () => {
    const p = store("05-jakob", { key: C, before: ["C", "F", "G", "C"], after: ["C"] });
    const hint = p.keyHint!;
    expect(hint).toMatchObject({ key: { tonic: "G", scale: "major" }, from: 4, to: 11, partial: true });
    p.acceptKeyHint(hint);
    expect(p.items[4].key).toEqual({ tonic: "G", scale: "major" });
    expect(p.items[12].key).toEqual(C);
    expect(p.key).toEqual(C);
  });

  it("Bereich über zwei Tonart-Abschnitte: nur der Abschnitt am Anfang, die Tonart danach bleibt", () => {
    // C F G C | „Bruder Jakob“ (G-Dur) über 8 N.C., ab dem 5. N.C. ein Wechsel nach D | C (gilt in D)
    const D: Key = { tonic: "D", scale: "major" };
    const p = store("05-jakob", { key: C, before: ["C", "F", "G", "C"], after: ["C"] });
    p.setKeyChange(8, D, "reinterpret");
    const last = p.items.length - 1;
    expect(keyAt(p.items, p.key, last)).toEqual(D);
    const hint = p.keyHint!;
    expect(hint).toMatchObject({ key: { tonic: "G", scale: "major" }, from: 4, to: 7, partial: true });
    p.acceptKeyHint(hint);
    expect(p.items.map((_, i) => keyAt(p.items, p.key, i).tonic)).toEqual(["C", "C", "C", "C", "G", "G", "G", "G", "D", "D", "D", "D", "D"]);
  });

  it("Nein: für denselben Bereich und dieselbe Melodie nicht erneut; nach einer Melodie-Änderung wieder", () => {
    const p = store("07-pophook", { key: C });
    p.dismissKeyHint();
    expect(p.keyHint).toBeNull();
    p.addNote({ start: 31, beats: 1, pitch: 57, velocity: 100 });
    expect(p.keyHint).not.toBeNull();
  });
});

describe("Alternativen an einer Stelle", () => {
  it("nur bei einem gewählten Element mit Melodie; Ersetzen behält Länge, Wechsel und Noten", () => {
    const p = store("01-entchen");
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    expect(p.alternativeIndex).toBe(-1);
    p.select(p.items[2].id);
    expect(p.alternativeIndex).toBe(2);
    const alts = p.alternatives();
    expect(alts.length).toBeGreaterThan(3);
    expect(alts.map((a) => chordKey(a.chord))).not.toContain(chordKey(p.items[2].chord!));
    const notes = absoluteNotes(p.items);
    const beats = p.items.map((i) => i.beats);
    expect(p.replaceWithAlternative(2, alts[0].chord)).toBe(true);
    expect(chordKey(p.items[2].chord!)).toBe(chordKey(alts[0].chord));
    expect(p.items.map((i) => i.beats)).toEqual(beats);
    expect(absoluteNotes(p.items)).toEqual(notes);
    expect(p.melodyFrictions.byItem[2]).toEqual([]);
    p.undo();
    expect(chordKey(p.items[2].chord!)).not.toBe(chordKey(alts[0].chord));
  });
});

describe("Sperren und alte Projekte", () => {
  it("in einem alten Projekt erzeugen die neuen Aktionen keinen Mischzustand", () => {
    const p = store("01-entchen");
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    const items = JSON.parse(JSON.stringify(p.items)).map((it: TimelineItem) => ({ ...it, chord: it.chord && { ...it.chord, split: undefined } }));
    const q = new ProjectStore({ ...defaultProjectData(), key: C, items, legacyVoicing: true });
    expect(q.legacyVoicing).toBe(true);
    expect(q.harmonizePlan({ variant: "plain", rhythm: "bar" })).toBeNull();
    expect(q.replaceWithAlternative(2, makeChord("A", "m"))).toBe(false);
    expect(q.acceptKeyHint({ key: { tonic: "A", scale: "minor" }, from: 0, to: 3 })).toBe(false);
    expect(q.items.some((i) => i.chord?.split)).toBe(false);
  });

  it("während der Sperre (Aufnahme) übernehmen Plan, Alternative und Hinweis nichts", () => {
    const p = store("07-pophook", { key: C });
    const plan = p.harmonizePlan({ variant: "plain", rhythm: "bar" })!;
    const hint = p.keyHint!;
    p.keyLocked = true;
    expect(p.keyLocked).toBe(true);
    expect(p.applyHarmonize(plan)).toBe(false);
    expect(p.acceptKeyHint(hint)).toBe(false);
    expect(p.replaceWithAlternative(1, makeChord("A", "m"))).toBe(false);
    expect(p.items.every((i) => !i.chord)).toBe(true);
  });
});

describe("Alternativen: Anzeige = Ergebnis", () => {
  it("jede angezeigte Alternative steht nach dem Ersetzen genau so in der Folge (Jazzig, auch tiefe Melodie)", () => {
    for (const id of ["01-entchen", "02-ode", "08-jazzlinie"]) {
      const p = store(id);
      p.applyHarmonize(p.harmonizePlan({ variant: "jazz", rhythm: "bar" })!);
      for (const i of [1, 3, 5]) {
        p.select(p.items[i].id);
        for (const a of p.alternatives()) {
          expect(p.alternativePlan(i, a.chord)[i].chord && chordKey(p.alternativePlan(i, a.chord)[i].chord!), `${id} @${i}`).toBe(chordKey(a.chord));
        }
      }
    }
  });
});

describe("Melodie in der Stimmführung", () => {
  it("„automatisch nachführen“ führt nach einer Melodie-Änderung unter die neue Melodie", () => {
    const p = store("01-entchen", { auto: true });
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    // Takt 4 (G4 als Ganze) eine Quarte tiefer: der Akkord rückt darunter
    const top = () => voiceChord(p.items[3].chord!).at(-1)!;
    p.removeNote(12);
    p.addNote({ start: 12, beats: 4, pitch: 62, velocity: 100 });
    expect(top()).toBeLessThan(62);
  });

  it("„Melodie als Spitzenton“ ist ein Verlaufsschritt und führt mit „automatisch nachführen“ sofort", () => {
    const p = store("01-entchen", { auto: true });
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    p.setMelodyAsTop(true);
    // Takt 2: G4 (Akkordton von C) ist jetzt Spitzenton
    expect(voiceChord(p.items[1].chord!).at(-1)).toBe(67);
    p.undo();
    expect(p.melodyAsTop).toBe(false);
  });

  it("Bearbeiten per Tastenfolge (ohne eigenen Schritt) führt ebenfalls nach; der Verlauf bleibt", () => {
    const p = store("01-entchen", { auto: true });
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    expect(above(p)).toBe(0);
    // Takt 4 (G4 als Ganze): die erste Änderung mit Schritt, weitere ohne (wie KnobGesture in melodyActions)
    p.editNote(12, { kind: "pitch", semis: -1 });
    const rev = p.historyRevision;
    for (let k = 0; k < 6; k++) p.editNote(12, { kind: "pitch", semis: -1 }, false);
    expect(p.historyRevision).toBe(rev);
    expect(above(p)).toBe(0);
    // nichts mehr zu tun für „Neu führen“
    const plan = p.revoicePlan()!;
    expect(plan.after.map((c) => c && voiceChord(c))).toEqual(p.items.map((i) => i.chord && voiceChord(i.chord)));
  });

  it("Bass-Vorschlag übernehmen mit „automatisch nachführen“ führt unter der Melodie", () => {
    const p = store("02-ode", { auto: true });
    p.applyHarmonize(p.harmonizePlan({ variant: "color", rhythm: "bar" })!);
    const before = above(p);
    const s = p.bassSuggestions[0];
    expect(s).toBeDefined();
    const preview = p.bassSuggestionPreview(s.index, "after")!.items.map((i) => i.chord && voiceChord(i.chord));
    expect(p.acceptBassSuggestion(s.index)).toBe(true);
    // vorher (ohne Melodie geführt) 16 Akkorde über der Melodie; jetzt höchstens einer mehr als vor dem Übernehmen –
    // Em7 über dem vorgeschlagenen Bass E2 passt nicht unter D4 (Oberstimmen eine Oktave über dem Bass), dort gilt die
    // Regel nicht
    expect(above(p)).toBeLessThanOrEqual(before + 1);
    // Vorschau = Ergebnis
    expect(p.items.slice(s.index - 1, s.index + 2).map((i) => i.chord && voiceChord(i.chord))).toEqual(preview);
  });

  it("Umstellung eines alten Projekts mit Melodie führt unter der Melodie", () => {
    const m = melody("01-entchen");
    const chords = ["C", "C", "F", "C", "F", "C", "F", "C", "G", "C"];
    const items = distributeNotes(chords.map((r, i): TimelineItem => ({ id: `${i}`, chord: makeChord(r, "maj", { octave: 4 }), beats: 4 })), parseMelody(m.text, m.meter));
    const p = new ProjectStore({ ...defaultProjectData(), key: m.key, items, legacyVoicing: true, voiceLeading: "jazzPop" });
    expect(p.migrateVoicing()).toBe(true);
    expect(above(p)).toBe(0);
  });

  it("mit „automatisch nachführen“ ist der Plan über die ganze Folge geführt: das nächste Nachführen ändert nichts", () => {
    for (const [id, variant] of [["02-ode", "jazz"], ["01-entchen", "color"], ["06-saints", "surprise"]] as const) {
      const p = store(id, { auto: true, before: ["G", "C"], after: ["F"] });
      const plan = p.harmonizePlan({ variant, rhythm: "bar" })!;
      p.applyHarmonize(plan);
      const now = p.items.map((i) => i.chord && voiceChord(i.chord));
      expect(now, id).toEqual(plan.items.map((i) => i.chord && voiceChord(i.chord)));
      const all = p.revoicePlan()!;
      expect(all.after.map((c) => c && voiceChord(c)), id).toEqual(now);
      // ebenso eine Alternative
      p.select(p.items[3].id);
      const alt = p.alternatives()[0];
      const altPlan = p.alternativePlan(3, alt.chord);
      p.replaceWithAlternative(3, alt.chord);
      expect(p.items.map((i) => i.chord && voiceChord(i.chord)), id).toEqual(altPlan.map((i) => i.chord && voiceChord(i.chord)));
      expect(p.revoicePlan()!.after.map((c) => c && voiceChord(c)), id).toEqual(p.items.map((i) => i.chord && voiceChord(i.chord)));
    }
  });

  it("ohne Melodie führt „Neu führen“ ohne Vorgaben", () => {
    const p = new ProjectStore({ ...defaultProjectData(), items: ["C", "A", "F", "G"].map((r, i) => ({ id: `${i}`, chord: makeChord(r, r === "A" ? "m" : "maj", { split: true }), beats: 4 })) });
    const plan = p.revoicePlan()!;
    const plain = revoiceSlots(p.items.map((i) => i.chord), "jazzPop", false, 0, 4, p.chordKeys);
    expect(plan.after.map((c) => c && voiceChord(c))).toEqual(plain.map((c) => c && voiceChord(c)));
  });
});

describe("Varianten des Reiters", () => {
  const sig = (plans: ReturnType<ProjectStore["harmonizeVariants"]>) => plans.map((x) => x.plan?.chords.map((c) => chordKey(c.chord)).join(" "));

  it("Neu würfeln einer Stufe ändert nur diese Stufe", () => {
    let changed = 0;
    for (const m of TEST_MELODIES) {
      const p = store(m.id);
      const base = sig(p.harmonizeVariants("bar", true));
      for (const [k, variant] of HARMONY_VARIANTS.entries()) {
        const rolled = sig(p.harmonizeVariants("bar", true, { [variant]: 1 }));
        expect(rolled.filter((_, i) => i !== k), `${m.id} ${variant}`).toEqual(base.filter((_, i) => i !== k));
        if (rolled[k] !== base[k]) changed++;
      }
    }
    // der Wurf selbst ändert die Stufe fast immer
    expect(changed).toBeGreaterThan(TEST_MELODIES.length * HARMONY_VARIANTS.length * 0.8);
  });

  it("die Suche ist zwischengespeichert: Pattern zuweisen sucht nicht neu, eine Länge ändern schon", () => {
    const p = store("01-entchen", { before: ["G"] });
    p.harmonizeVariants("free", true);
    const n = p.harmonizeSearches;
    p.harmonizeVariants("free", true);
    expect(p.harmonizeSearches).toBe(n);
    p.assignPattern(p.items[0].id, p.patterns[0].id);
    const plans = p.harmonizeVariants("free", true);
    expect(p.harmonizeSearches).toBe(n);
    // der Plan gilt für den neuen Stand (Übernehmen nicht abgelehnt) und behält das Pattern
    expect(p.applyHarmonize(plans[0].plan!)).toBe(true);
    expect(p.items[0].patternId).toBe(p.patterns[0].id);
    p.undo();
    p.resize(p.items[3].id, 6);
    p.harmonizeVariants("free", true);
    expect(p.harmonizeSearches).toBeGreaterThan(n);
  });

  it("Auswahl nach dem Übernehmen = ganzer Bereich, auch mit festgenagelten Akkorden am Rand", () => {
    const p = store("01-entchen", { before: ["C"] });
    p.applyHarmonize(p.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    const last = p.items.length - 1;
    p.setInversion(p.items[last].id, 1);
    expect(p.items[last].chord!.pinned).toBe(true);
    p.select(p.items[1].id);
    p.extendSelection(p.items[last].id);
    const before = p.selectionRange;
    const plan = p.harmonizePlan({ variant: "color", rhythm: "bar", keepPinned: true })!;
    expect([plan.rangeFrom, plan.rangeTo]).toEqual([1, last]);
    p.applyHarmonize(plan);
    expect(p.selectionRange).toEqual(before);
  });

  it("nur festgenagelte Akkorde im Bereich: ein Plan ohne neue Akkorde; über 512 Elemente: kein Plan", () => {
    const p = store("01-entchen", { before: ["C"] });
    p.setInversion(p.items[0].id, 1);
    p.select(p.items[0].id);
    const plan = p.harmonizePlan({ variant: "plain", rhythm: "bar", keepPinned: true })!;
    expect(plan.chords).toEqual([]);
    const q = store("08-jazzlinie", { repeat: 20 });
    expect(q.items.length).toBe(160);
    expect(q.harmonizePlan({ variant: "plain", rhythm: "pulse" })).toBeNull();
    expect(q.harmonizePlan({ variant: "plain", rhythm: "bar" })).not.toBeNull();
  });

  it("Tonart- und Taktartwechsel im Bereich bleiben beim Übernehmen an ihrer Stelle", () => {
    const p = store("01-entchen");
    p.setKeyChange(4, { tonic: "F", scale: "major" }, "reinterpret");
    p.setMeterChange(6, { num: 3, den: 4 });
    const bars = () => p.barMap.map((b) => `${b.start}:${b.meter.num}/${b.meter.den}`);
    // geltende Tonart je Beat
    const keys = () => {
      const starts = startBeats(p.items);
      return Array.from({ length: 36 }, (_, b) => keyAt(p.items, p.key, starts.filter((s) => s <= b).length - 1).tonic);
    };
    const b0 = bars();
    const k0 = keys();
    for (const rhythm of ["bar", "free"] as const) {
      p.applyHarmonize(p.harmonizePlan({ variant: "jazz", rhythm })!);
      expect(bars(), rhythm).toEqual(b0);
      expect(keys(), rhythm).toEqual(k0);
      p.undo();
    }
  });

  it("Vorschau-Ausschnitt mit hineinklingender Note", () => {
    // Takt 1: C4 als Ganze über zwei Takte gehalten (gehört zum Element 0, klingt in Element 1 hinein)
    const items = distributeNotes(
      [{ id: "a", chord: makeChord("C", "maj"), beats: 4 }, { id: "b", chord: makeChord("F", "maj"), beats: 4 }] as TimelineItem[],
      [{ start: 0, beats: 6, pitch: 60, velocity: 90 }, { start: 6, beats: 2, pitch: 62, velocity: 90 }],
    );
    const slice = previewSlice(items, 1, 1);
    expect(slice.length).toBe(1);
    expect(absoluteNotes(slice)).toEqual([{ start: 0, beats: 2, pitch: 60, velocity: 90 }, { start: 2, beats: 2, pitch: 62, velocity: 90 }]);
  });

  it("abgelehnte Tonart-Hinweise gelten nicht über das Laden hinaus", () => {
    const p = store("07-pophook", { key: C });
    p.dismissKeyHint();
    expect(p.keyHint).toBeNull();
    p.load({ ...defaultProjectData(), key: C, items: JSON.parse(JSON.stringify(p.items)) as TimelineItem[] });
    expect(p.keyHint).not.toBeNull();
  });
});
