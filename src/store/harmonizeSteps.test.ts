// Die Varianten des Reiters „Melodie“ schrittweise – je Schritt höchstens eine Stufe (eine Planung), am Ende genau das
// Ergebnis von `harmonizeVariants`; ändert sich die Folge, brechen die Schritte ab.
import { describe, expect, it, vi } from "vitest";
import { ProjectStore, defaultProjectData, type HarmonizePlan } from "./project.svelte";
import { distributeNotes } from "./melody";
import type { TimelineItem } from "./progression";
import type { HarmonyRhythm } from "./harmonize";
import { barBeats } from "../meter";
import { TEST_MELODIES, parseMelody } from "../testing/melodies";
import type { HarmonyVariant, Key } from "../theory";

function projectOf(id: string): ProjectStore {
  const m = TEST_MELODIES.find((x) => x.id === id)!;
  const notes = parseMelody(m.text, m.meter);
  const bar = barBeats(m.meter);
  const n = Math.ceil(notes.reduce((e, x) => Math.max(e, x.start + x.beats), 0) / bar - 1e-9);
  const items = distributeNotes(Array.from({ length: n }, (_, i): TimelineItem => ({ id: `nc${i}`, chord: null, beats: bar })), notes);
  return new ProjectStore({ ...defaultProjectData(), key: m.key as Key, meter: m.meter, items });
}

// neue Elemente bekommen frische IDs – verglichen wird alles außer der ID
const summary = (plans: { variant: HarmonyVariant; plan: HarmonizePlan | null }[]) =>
  plans.map(({ variant, plan }) => ({
    variant, chords: plan?.chords, items: plan?.items.map(({ id: _, ...rest }) => rest), from: plan?.rangeFrom, to: plan?.rangeTo,
  }));

describe("Harmonisieren schrittweise", () => {
  it("je Schritt höchstens eine Planung; am Ende genau das Ergebnis von harmonizeVariants (mit und ohne Würfe)", () => {
    for (const id of ["02-ode", "04-greensleeves", "07-pophook"]) {
      for (const rhythm of ["bar", "free"] as HarmonyRhythm[]) {
        for (const seeds of [{}, { jazz: 1 }, { plain: 2, surprise: 1 }] as Partial<Record<HarmonyVariant, number>>[]) {
          const whole = projectOf(id).harmonizeVariants(rhythm, true, seeds);
          const p = projectOf(id);
          const planOn = vi.spyOn(p as never as { planOn: () => unknown }, "planOn");
          const steps = p.harmonizeSteps(rhythm, true, seeds);
          expect(planOn).not.toHaveBeenCalled();
          let n = 0;
          let more = true;
          while (more) {
            const before = planOn.mock.calls.length;
            more = steps.step();
            expect(planOn.mock.calls.length - before).toBe(1);
            n++;
            // fertige Stufen erscheinen in der Reihenfolge des Reiters, eine gewürfelte erst nach ihrem Wurf
            expect(steps.plans.every(({ variant }) => !seeds[variant] || n > 5)).toBe(true);
          }
          expect(n).toBe(5 + Object.keys(seeds).length);
          expect(steps.done).toBe(true);
          expect(steps.step()).toBe(false);
          expect(planOn.mock.calls.length).toBe(n);
          expect(summary(steps.plans)).toEqual(summary(whole));
          for (const { plan } of steps.plans) expect(plan!.base).toBe(p.items);
        }
      }
    }
  }, 120_000);

  it("ändert sich die Folge zwischen zwei Schritten, rechnen die Schritte nicht weiter (stale)", () => {
    const p = projectOf("07-pophook");
    const steps = p.harmonizeSteps("bar", true);
    expect(steps.step()).toBe(true);
    expect(steps.plans.map((x) => x.variant)).toEqual(["plain"]);
    p.resize(p.items[7].id, 2, true);
    expect(steps.step()).toBe(false);
    expect(steps.stale).toBe(true);
    expect(steps.done).toBe(false);
    expect(steps.plans.map((x) => x.variant)).toEqual(["plain"]);
    // der fertige Plan gehört zum alten Stand und wird abgelehnt
    expect(p.applyHarmonize(steps.plans[0].plan!)).toBe(false);
  });

  it("ohne Bereich bzw. im alten Projekt: sofort fertig, keine Stufen", () => {
    const empty = new ProjectStore(defaultProjectData());
    const s = empty.harmonizeSteps("bar", true);
    expect(s.done).toBe(true);
    expect(s.step()).toBe(false);
    expect(s.plans).toEqual([]);
  });
});
