// Reiter „Melodie“: Reaktivität und Laufzeit: entprellte Neuberechnung, Zwischenspeicher der Suche, kein Neustart der
// Wiedergabe durch den Tonart-Hinweis; Stufen je in einer eigenen Aufgabe, Alternativen entprellt. Eine Rechnung
// beginnt mit `harmonizeSteps`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { ProjectStore, defaultProjectData, type HarmonizePlan } from "../store/project.svelte";
import type { HarmonyVariant } from "../theory";
import type { HarmonyRhythm } from "../store/harmonize";
import { TEST_MELODIES, parseMelody } from "../testing/melodies";
import { distributeNotes } from "../store/melody";
import { HARMONIZE_DELAY, harmonizeView, type HarmonizeView } from "./harmonizeView.svelte";
import { restartDependencies } from "./restartWatch.svelte";

/**
 * Ruhezeit und die Kette der Stufen danach (je Stufe eine eigene Aufgabe; die nachgebildeten Timer verzögern eine
 * Aufgabe mit 0 ms, die während eines Timers angelegt wird, um 1 ms).
 */
const afterRest = () => vi.advanceTimersByTime(HARMONIZE_DELAY + 20);

function setup() {
  const m = TEST_MELODIES.find((x) => x.id === "07-pophook")!;
  const items = distributeNotes(Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 })), parseMelody(m.text, m.meter));
  const project = new ProjectStore({ ...defaultProjectData(), key: { tonic: "C", scale: "major" }, items });
  const req = $state({ rhythm: "free" as HarmonyRhythm, keepPinned: true });
  const calls = vi.spyOn(project, "harmonizeSteps");
  let view!: HarmonizeView;
  let restarts = 0;
  const stop = $effect.root(() => {
    view = harmonizeView(project, () => ({ rhythm: req.rhythm, keepPinned: req.keepPinned, seeds: {} }));
    const deps = restartDependencies(project);
    $effect(() => {
      deps();
      restarts++;
    });
  });
  flushSync();
  // die übrigen Stufen nach dem Öffnen
  vi.runAllTimers();
  return { project, view: () => view, calls, stop, req, restarts: () => restarts };
}

describe("Reiter „Melodie“: Neuberechnung", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("beim Öffnen sofort; Längen ziehen rechnet erst nach der Ruhe einmal, Pattern zuweisen sucht nicht neu", () => {
    const { project, view, calls, stop } = setup();
    expect(view().plans.map((x) => x.variant)).toEqual(["plain", "color", "rock", "jazz", "surprise"]);
    expect(view().pending).toBe(false);
    const n = calls.mock.calls.length;
    const first = view().plans;
    // vier Bewegungen beim Ziehen, je < Ruhezeit
    const id = project.items[7].id;
    for (const b of [4.5, 5, 5.5, 6]) {
      project.resize(id, b, b === 4.5);
      flushSync();
      vi.advanceTimersByTime(HARMONIZE_DELAY / 3);
    }
    expect(calls.mock.calls.length).toBe(n);
    expect(view().pending).toBe(true);
    expect(view().plans.map((e) => e.plan)).toEqual(first.map((e) => e.plan));
    expect(view().plans.every((e, i) => e.plan === first[i].plan && e.pending)).toBe(true);
    afterRest();
    expect(calls.mock.calls.length).toBe(n + 1);
    expect(view().pending).toBe(false);
    // Pattern zuweisen: neu zusammengesetzt, aber keine neue Suche
    const searches = project.harmonizeSearches;
    project.assignPattern(project.items[1].id, project.patterns[0].id);
    flushSync();
    afterRest();
    expect(project.harmonizeSearches).toBe(searches);
    stop();
  });

  it("geänderte Einstellung (Akkordwechsel) rechnet nach der Ruhe neu", () => {
    const { view, calls, stop, req } = setup();
    const n = calls.mock.calls.length;
    req.rhythm = "bar";
    flushSync();
    expect(view().pending).toBe(true);
    afterRest();
    expect(calls.mock.calls.length).toBe(n + 1);
    expect(calls.mock.lastCall?.[0]).toBe("bar");
    stop();
  });

  it("Tonart-Hinweis übernehmen startet die Wiedergabe nicht neu, eine Variante übernehmen einmal", () => {
    const { project, view, stop, restarts } = setup();
    let r = restarts();
    expect(project.acceptKeyHint(project.keyHint!)).toBe(true);
    flushSync();
    expect(restarts() - r).toBe(0);
    afterRest();
    r = restarts();
    expect(project.applyHarmonize(view().plans[0].plan!)).toBe(true);
    flushSync();
    expect(restarts() - r).toBe(1);
    stop();
  });
});

describe("Reiter „Melodie“: Anfang und Fehler", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("ändert sich die Folge zwischen dem Anlegen und dem ersten Effekt-Lauf, gilt die Anzeige als veraltet", () => {
    const m = TEST_MELODIES.find((x) => x.id === "07-pophook")!;
    const items = distributeNotes(Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 })), parseMelody(m.text, m.meter));
    const project = new ProjectStore({ ...defaultProjectData(), key: { tonic: "C", scale: "major" }, items });
    const calls = vi.spyOn(project, "harmonizeSteps");
    let view!: HarmonizeView;
    const stop = $effect.root(() => {
      view = harmonizeView(project, () => ({ rhythm: "bar", keepPinned: true, seeds: {} }));
      // vor dem ersten Effekt-Lauf (z. B. im selben Durchlauf wie das Öffnen des Reiters)
      project.resize(project.items[7].id, 6, true);
    });
    flushSync();
    expect(calls.mock.calls.length).toBe(1);
    expect(view.pending).toBe(true);
    afterRest();
    expect(calls.mock.calls.length).toBe(2);
    expect(view.pending).toBe(false);
    expect(view.plans[0].plan!.base.map((i) => i.beats)).toEqual(project.items.map((i) => i.beats));
    stop();
  });

  it("ohne Änderung bis zum ersten Lauf: keine zweite Rechnung", () => {
    const { view, calls, stop } = setup();
    expect(calls.mock.calls.length).toBe(1);
    expect(view().pending).toBe(false);
    vi.advanceTimersByTime(HARMONIZE_DELAY * 2);
    expect(calls.mock.calls.length).toBe(1);
    stop();
  });

  it("wirft die Rechnung, bleibt die Anzeige nicht als „wird berechnet …“ hängen", () => {
    const { project, view, calls, stop } = setup();
    calls.mockImplementationOnce(() => {
      throw new Error("Testfehler");
    });
    // (die Alternativen werden in derselben Aufgabe vorher gerechnet)
    project.resize(project.items[7].id, 6, true);
    flushSync();
    expect(view().pending).toBe(true);
    expect(() => vi.advanceTimersByTime(HARMONIZE_DELAY)).toThrow("Testfehler");
    expect(view().pending).toBe(false);
    // die nächste Änderung rechnet wieder
    project.resize(project.items[7].id, 5, true);
    flushSync();
    afterRest();
    expect(view().pending).toBe(false);
    expect(view().plans[0].plan!.base.map((i) => i.beats)).toEqual(project.items.map((i) => i.beats));
    stop();
  });
});

describe("Reiter „Melodie“: Stufen je in einer eigenen Aufgabe", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function open(seeds: Partial<Record<HarmonyVariant, number>> = {}) {
    const m = TEST_MELODIES.find((x) => x.id === "07-pophook")!;
    const items = distributeNotes(Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 })), parseMelody(m.text, m.meter));
    const project = new ProjectStore({ ...defaultProjectData(), key: { tonic: "A", scale: "minor" }, items });
    const planOn = vi.spyOn(project as never as { planOn: () => unknown }, "planOn");
    let view!: HarmonizeView;
    const stop = $effect.root(() => {
      view = harmonizeView(project, () => ({ rhythm: "free", keepPinned: true, seeds }));
    });
    return { project, planOn, view: () => view, stop };
  }

  /** Läuft die anstehenden Aufgaben einzeln ab; je Aufgabe die Zahl der Planungen. */
  function tasks(planOn: { mock: { calls: unknown[] } }): number[] {
    const out: number[] = [];
    while (vi.getTimerCount()) {
      const before = planOn.mock.calls.length;
      vi.advanceTimersToNextTimer();
      out.push(planOn.mock.calls.length - before);
    }
    return out;
  }

  const summary = (plans: { variant: HarmonyVariant; plan: HarmonizePlan | null | undefined }[]) =>
    plans.map(({ variant, plan }) => ({ variant, chords: plan?.chords, items: plan?.items.map(({ id: _, ...rest }) => rest) }));

  it("beim Öffnen sofort die erste Stufe, die übrigen je in einer Aufgabe; Ergebnis wie harmonizeVariants", () => {
    const seeds = { jazz: 1 };
    const { project, planOn, view, stop } = open(seeds);
    // synchron beim Öffnen: genau eine Stufe
    expect(planOn).toHaveBeenCalledTimes(1);
    expect(view().plans.map((e) => [e.variant, e.pending, e.plan === undefined])).toEqual([
      ["plain", false, false], ["color", true, true], ["rock", true, true], ["jazz", true, true], ["surprise", true, true],
    ]);
    expect(view().pending).toBe(true);
    flushSync();
    // fünf Stufen, davon eine gewürfelt: noch fünf Aufgaben mit je einer Planung
    expect(tasks(planOn)).toEqual([1, 1, 1, 1, 1]);
    expect(view().pending).toBe(false);
    expect(summary(view().plans)).toEqual(summary(project.harmonizeVariants("free", true, seeds)));
    for (const e of view().plans) expect(e.plan!.base).toBe(project.items);
    stop();
  });

  it("nach einer Änderung: entprellt, dann je Aufgabe eine Stufe; die Anzeige füllt sich stufenweise", () => {
    const { project, planOn, view, stop } = open();
    flushSync();
    tasks(planOn);
    const old = view().plans.map((e) => e.plan);
    project.resize(project.items[7].id, 6, true);
    flushSync();
    expect(view().plans.every((e) => e.pending)).toBe(true);
    const counts = tasks(planOn);
    // die Ruhezeit (Alternativen und erste Stufe), dann vier weitere Stufen
    expect(counts).toEqual([1, 1, 1, 1, 1]);
    expect(view().plans.every((e, i) => !e.pending && e.plan !== old[i] && e.plan!.base === project.items)).toBe(true);
    stop();
  });

  it("eine Änderung mitten in der Kette verwirft den Rest; veraltete Stufen bleiben gesperrt", () => {
    const { project, planOn, view, stop } = open();
    flushSync();
    vi.advanceTimersToNextTimer();
    expect(view().plans.map((e) => e.pending)).toEqual([false, false, true, true, true]);
    const n = planOn.mock.calls.length;
    project.resize(project.items[7].id, 6, true);
    flushSync();
    expect(view().plans.every((e) => e.pending)).toBe(true);
    // keine Stufe der alten Kette mehr; erst nach der Ruhe die neue
    vi.advanceTimersByTime(HARMONIZE_DELAY - 1);
    expect(planOn.mock.calls.length).toBe(n);
    afterRest();
    expect(planOn.mock.calls.length).toBe(n + 5);
    expect(view().plans.every((e) => !e.pending && e.plan!.base === project.items)).toBe(true);
    stop();
  });

  it("Schließen des Reiters verwirft die Kette", () => {
    const { planOn, stop } = open();
    flushSync();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(planOn).toHaveBeenCalledTimes(1);
  });
});

describe("Reiter „Melodie“: Alternativen entprellt", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("Tastenfolge an einer Note: keine Alternativen je Tastendruck, nach der Ruhe einmal; solange gesperrt", () => {
    const { project, view, stop } = setup();
    project.applyHarmonize(view().plans[0].plan!);
    flushSync();
    project.select(project.items[1].id);
    flushSync();
    afterRest();
    expect(project.alternativeIndex).toBe(1);
    expect(view().alternatives.index).toBe(1);
    expect(view().alternativesPending).toBe(false);
    const alts = vi.spyOn(project, "alternatives");
    const start = project.melody.find((n) => n.start >= 4)!.start;
    for (let k = 0; k < 10; k++) {
      project.editNote(start, { kind: "pitch", semis: k % 2 ? -1 : 1 }, false);
      flushSync();
      vi.advanceTimersByTime(HARMONIZE_DELAY / 3);
      expect(view().alternativesPending).toBe(true);
    }
    expect(alts).not.toHaveBeenCalled();
    afterRest();
    expect(alts).toHaveBeenCalledTimes(1);
    expect(view().alternativesPending).toBe(false);
    expect(view().alternatives.index).toBe(1);
    stop();
  });
});

describe("Reiter „Melodie“: Ansicht B", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("ohne Varianten: nur die Alternativen, keine Suche; zurück in Ansicht A rechnet sofort wie beim Öffnen", () => {
    const m = TEST_MELODIES.find((x) => x.id === "07-pophook")!;
    const items = distributeNotes(Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 })), parseMelody(m.text, m.meter));
    const project = new ProjectStore({ ...defaultProjectData(), key: { tonic: "A", scale: "minor" }, items });
    project.select(project.items[2].id);
    const req = $state({ variants: false });
    const calls = vi.spyOn(project, "harmonizeSteps");
    let view!: HarmonizeView;
    const stop = $effect.root(() => {
      view = harmonizeView(project, () => ({ rhythm: "bar", keepPinned: true, seeds: {}, variants: req.variants }));
    });
    flushSync();
    vi.runAllTimers();
    expect(calls).not.toHaveBeenCalled();
    expect(view.plans).toEqual([]);
    expect(view.alternatives.index).toBe(2);
    expect(view.alternatives.list.length).toBeGreaterThan(0);
    expect(view.pending).toBe(false);
    // „Ganze Melodie harmonisieren …“: Auswahl auf, Varianten an
    project.select(null);
    req.variants = true;
    flushSync();
    // sofort die erste Stufe (nicht erst nach 150 ms ohne Karten), die übrigen je in einer Aufgabe
    expect(calls).toHaveBeenCalledTimes(1);
    expect(view.plans[0]).toMatchObject({ variant: "plain", pending: false });
    expect(view.plans[0].plan).toBeTruthy();
    expect(view.alternatives.index).toBe(-1);
    vi.runAllTimers();
    expect(calls).toHaveBeenCalledTimes(1);
    expect(view.plans.map((x) => x.variant)).toEqual(["plain", "color", "rock", "jazz", "surprise"]);
    expect(view.alternatives.index).toBe(-1);
    expect(view.pending).toBe(false);
    stop();
  });
});
