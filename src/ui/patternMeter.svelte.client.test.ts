import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import { setPatternMeter } from "../pattern/model";
import { restartDependencies } from "./restartWatch.svelte";

// Laufzeit-Test (Projekt „client“): Taktart des Patterns ändern (Pattern-Editor) ist ein Verlaufsschritt und startet
// die laufende Wiedergabe einmal neu – ebenso Rückgängig.
describe("Pattern-Taktart: Neustart und Verlauf", () => {
  it("ändern und rückgängig starten je einmal neu", () => {
    const project = new ProjectStore();
    project.voiceLeading = "off";
    for (const r of ["C", "F"]) project.append(makeChord(r, "maj"));
    let runs = 0;
    const stop = $effect.root(() => {
      const deps = restartDependencies(project);
      $effect(() => {
        deps();
        runs++;
      });
    });
    flushSync();
    const id = project.defaultPattern.id;
    const before = runs;
    project.updatePattern(id, (p) => setPatternMeter(p, { num: 3, den: 4 }));
    flushSync();
    expect(runs - before).toBe(1);
    expect(project.defaultPattern.meter).toEqual({ num: 3, den: 4 });
    expect(project.defaultPattern.steps).toHaveLength(12);
    project.undo();
    flushSync();
    expect(runs - before).toBe(2);
    expect(project.defaultPattern.meter).toEqual({ num: 4, den: 4 });
    stop();
  });
});
