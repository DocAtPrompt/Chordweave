import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import type { Bar } from "../store/progression";
import { rulerBars } from "./meterDialogs";

// Laufzeit-Test (Projekt „client“): das Lineal der Timeline ist ein $derived über `project.barMap` – hier läuft ein
// Effekt wirklich und muss jeder Änderung von Taktart, Länge und Verlauf folgen.
function setup() {
  const project = new ProjectStore();
  project.voiceLeading = "off";
  for (const r of ["C", "F", "G", "C"]) project.append(makeChord(r, "maj"));
  let shown: Bar[] = [];
  let runs = 0;
  const stop = $effect.root(() => {
    const ruler = $derived(rulerBars(project.barMap, 4));
    $effect(() => {
      shown = ruler;
      runs++;
    });
  });
  flushSync();
  const starts = () => shown.map((b) => b.start);
  return { project, stop, starts, runs: () => runs, shown: () => shown };
}

describe("Lineal folgt der Takt-Abbildung", () => {
  it("Anfangstaktart, Taktartwechsel, Länge, Entfernen, Rückgängig", () => {
    const { project, stop, starts, runs, shown } = setup();
    expect(starts()).toEqual([0, 4, 8, 12, 16]);

    project.select(project.items[0].id);
    expect(project.setSectionMeter({ num: 3, den: 4 })).toBe(true);
    flushSync();
    // 4 Akkorde à ein Takt 4/4 = 16 Viertel → in 3/4 sechs Takte (der letzte reicht über das Ende) + ein leerer.
    expect(starts()).toEqual([0, 3, 6, 9, 12, 15, 18]);

    const id = project.items[2].id;
    expect(project.setMeterChange(id, { num: 7, den: 8 })).toBe(true);
    flushSync();
    // Wechsel bei Beat 8: Takt 6–8 verkürzt, ab 8 Takte à 3½.
    expect(shown().find((b) => b.start === 6)).toMatchObject({ length: 2, short: true });
    expect(starts().filter((s) => s >= 8)).toEqual([8, 11.5, 15, 18.5]);

    const before = runs();
    project.resize(project.items[1].id, 2);
    flushSync();
    expect(runs()).toBeGreaterThan(before);
    expect(shown().some((b) => b.short)).toBe(false);

    expect(project.removeMeterChange(id)).toBe(true);
    flushSync();
    expect(shown().every((b) => b.meter.num === 3 && b.meter.den === 4)).toBe(true);

    project.undo();
    flushSync();
    expect(shown().some((b) => b.meter.den === 8)).toBe(true);
    stop();
  });

  it("gesperrt (Aufnahme): Taktart-Aktionen ändern nichts", () => {
    const { project, stop, starts } = setup();
    project.keyLocked = true;
    expect(project.setSectionMeter({ num: 3, den: 4 })).toBe(false);
    expect(project.setMeterChange(project.items[1].id, { num: 6, den: 8 })).toBe(false);
    flushSync();
    expect(starts()).toEqual([0, 4, 8, 12, 16]);
    stop();
  });
});
