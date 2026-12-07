import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord, type Key } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import { toggleStep } from "../pattern/model";
import { restartDependencies } from "./restartWatch.svelte";

const G: Key = { tonic: "G", scale: "major" };

// Laufzeit-Test (Projekt „client“): der Effekt läuft wirklich; gezählt wird, wie oft er nach einer Änderung erneut
// läuft – wie der Neustart-Effekt in App.svelte (dort startet jeder Lauf die Wiedergabe nach 150 ms neu).
function setup(loop: boolean) {
  const project = new ProjectStore();
  project.voiceLeading = "off";
  for (const r of ["C", "F", "D", "G"]) project.append(makeChord(r, "maj"));
  project.loop.enabled = loop;
  let runs = 0;
  const stop = $effect.root(() => {
    const deps = restartDependencies(project);
    $effect(() => {
      deps();
      runs++;
    });
  });
  flushSync();
  /** Läufe des Effekts nach der Änderung. */
  const after = (change: () => void): number => {
    const before = runs;
    change();
    flushSync();
    return runs - before;
  };
  return { project, after, stop };
}

describe("Neustart der Wiedergabe: Abhängigkeiten", () => {
  for (const loop of [false, true]) {
    describe(`Loop ${loop ? "an" : "aus"}`, () => {
      it("neu deuten (Wechsel setzen, entfernen, Tonart eines späteren Abschnitts) startet nicht neu", () => {
        const { project, after, stop } = setup(loop);
        const id = project.items[2].id;
        expect(after(() => project.setKeyChange(id, G, "reinterpret"))).toBe(0);
        expect(after(() => project.removeKeyChange(id))).toBe(0);
        expect(after(() => project.setKeyChange(id, G, "reinterpret"))).toBe(0);
        project.select(project.items[3].id);
        flushSync();
        expect(after(() => project.setSectionKey({ tonic: "A", scale: "minor" }))).toBe(0);
        expect(project.items[2].key).toEqual({ tonic: "A", scale: "minor" });
        stop();
      });

      it("Längenänderung, Transponieren und Akkordänderung starten je einmal neu", () => {
        const { project, after, stop } = setup(loop);
        expect(after(() => project.resize(project.items[0].id, 2))).toBe(1);
        project.select(project.items[1].id);
        flushSync();
        expect(after(() => project.transposeSelection(2))).toBe(1);
        expect(after(() => project.setCurrent(makeChord("E", "m")))).toBe(1);
        stop();
      });

      it("Taktartwechsel und Anfangstaktart starten je einmal neu (Pattern-Ausrichtung), unveränderte Taktart nicht", () => {
        const { project, after, stop } = setup(loop);
        const id = project.items[2].id;
        expect(after(() => project.setMeterChange(id, { num: 3, den: 4 }))).toBe(1);
        expect(after(() => project.setMeterChange(id, { num: 3, den: 4 }))).toBe(0);
        expect(after(() => project.removeMeterChange(id))).toBe(1);
        project.select(project.items[0].id);
        flushSync();
        expect(after(() => project.setSectionMeter({ num: 6, den: 8 }))).toBe(1);
        expect(after(() => project.setSectionMeter({ num: 6, den: 8, groups: [3, 3] }))).toBe(0);
        stop();
      });

      it("entfällt beim Neudeuten ein überflüssig gewordener „Taktanfang hier“ (Taktraster gleich), startet nichts neu", () => {
        const { project, after, stop } = setup(loop);
        expect(after(() => project.resize(project.items[0].id, 2))).toBe(1);
        expect(after(() => project.setMeterChange(project.items[1].id, { num: 4, den: 4 }))).toBe(1); // Taktanfang hier bei Beat 2
        expect(project.items[1].meter).toBeTruthy();
        // Wechsel liegt jetzt auf einem Taktanfang; resize räumt ihn bewusst nicht auf
        expect(after(() => project.resize(project.items[0].id, 4))).toBe(1);
        expect(project.items[1].meter).toBeTruthy();
        project.select(project.items[3].id);
        flushSync();
        expect(after(() => project.setSectionKey(G))).toBe(0); // nur neu deuten, räumt dabei den Wechsel auf
        expect(project.items[1].meter).toBeUndefined();
        // Rückgängig stellt ihn wieder her – ebenfalls ohne Neustart; ein echter Taktartwechsel weiterhin genau einmal
        expect(after(() => project.undo())).toBe(0);
        expect(project.items[1].meter).toBeTruthy();
        expect(after(() => project.redo())).toBe(0);
        expect(after(() => project.setMeterChange(project.items[2].id, { num: 3, den: 4 }))).toBe(1);
        expect(after(() => project.undo())).toBe(1);
        expect(after(() => project.redo())).toBe(1);
        stop();
      });

      it("Loop-Schalter, Loop-Bereich und Patterns starten neu", () => {
        const { project, after, stop } = setup(loop);
        expect(after(() => (project.loop = { enabled: true, start: 4, end: 12 }))).toBe(1);
        expect(after(() => (project.loop = { enabled: !loop, start: 4, end: 8 }))).toBe(1);
        const copy = project.duplicatePattern(project.defaultPatternId)!;
        expect(after(() => project.setDefaultPattern(copy))).toBe(1);
        expect(after(() => project.updatePattern(copy, (p) => toggleStep(p, 1)))).toBe(1);
        stop();
      });
    });
  }
});
