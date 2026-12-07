import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import { restartDependencies } from "./restartWatch.svelte";

// Laufzeit-Test (Projekt „client“, Muster restartWatch): Melodie-Änderungen ändern den Klang und starten die laufende
// Wiedergabe neu; ein N.C. ist klanglich kein Akkord.
function setup() {
  const project = new ProjectStore();
  project.voiceLeading = "off";
  for (const r of ["C", "F", "G"]) project.append(makeChord(r, "maj"));
  let runs = 0;
  const stop = $effect.root(() => {
    const deps = restartDependencies(project);
    $effect(() => {
      deps();
      runs++;
    });
  });
  flushSync();
  const after = (change: () => void): number => {
    const before = runs;
    change();
    flushSync();
    return runs - before;
  };
  return { project, after, stop };
}

describe("Neustart der Wiedergabe: Melodie und N.C.", () => {
  it("Note setzen, ändern, löschen und Aufnahme starten je einmal neu", () => {
    const { project, after, stop } = setup();
    const note = { start: 1, beats: 1, pitch: 60, velocity: 100 };
    expect(after(() => project.addNote(note))).toBe(1);
    expect(after(() => project.editNote(1, { kind: "pitch", semis: 2 }))).toBe(1);
    expect(after(() => project.editNote(1, { kind: "pitch", semis: 1 }, false))).toBe(1);
    expect(after(() => project.removeNote(1))).toBe(1);
    expect(after(() => project.replaceMelody(0, 12, [note]))).toBe(1);
    stop();
  });
  it("Akkord → N.C. und N.C. füllen starten neu; „Melodie als Spitzenton“ allein nicht", () => {
    const { project, after, stop } = setup();
    const id = project.items[1].id;
    expect(after(() => project.clearChord(id))).toBe(1);
    project.select(id);
    flushSync();
    expect(after(() => project.insertAfterReference(makeChord("D", "m")))).toBe(1);
    expect(after(() => project.setMelodyAsTop(true))).toBe(0);
    stop();
  });
});
