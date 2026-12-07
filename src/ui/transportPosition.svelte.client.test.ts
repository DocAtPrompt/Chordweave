import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import { makeFmt } from "../i18n/fmt";
import { transportPosition } from "./transportPosition.svelte";

// Laufzeit-Test (Projekt „client“): die Anzeige der Transportzeile folgt Position, Taktartwechseln und Tempo.
describe("Transportanzeige „Takt x · y“ und ♩.", () => {
  it("folgt Position, Anfangstaktart, Wechseln und BPM", () => {
    const project = new ProjectStore();
    project.voiceLeading = "off";
    for (const r of ["C", "F", "G"]) project.append(makeChord(r, "maj"));
    let position = $state(0);
    const seen: string[] = [];
    const f = makeFmt("de");
    const stop = $effect.root(() => {
      const view = transportPosition(project, () => position);
      $effect(() => {
        seen.push(`${view.text(f)}|${view.dotted(f) ?? "-"}`);
      });
    });
    flushSync();
    position = 5.5;
    flushSync();
    project.setMeterChange(1, { num: 6, den: 8 });
    flushSync();
    project.bpm = 120;
    flushSync();
    position = 7;
    flushSync();
    project.setMeterChange(0, { num: 3, den: 4 });
    flushSync();
    expect(seen).toEqual([
      "Takt 1 · 1|-",
      "Takt 2 · 2|-",
      // C 4 Viertel (4/4), ab F 6/8 (Takte zu 3 Vierteln): 5,5 = Takt 2 · 2 (zweite punktierte Viertel ab 4)
      "Takt 2 · 2|♩. = 64",
      "Takt 2 · 2|♩. = 80",
      "Takt 3 · 1|♩. = 80",
      // Anfangstaktart 3/4: C hat 4 Viertel → Takt 1 voll, Takt 2 verkürzt (1 Viertel), dann 6/8 ab 4.
      "Takt 4 · 1|♩. = 80",
    ]);
    stop();
  });

  it("Clock „folgen“: ♩. aus dem Tempo der Clock, ohne Tempo ausgeblendet", () => {
    const project = new ProjectStore();
    project.voiceLeading = "off";
    project.append(makeChord("C", "maj"));
    project.setMeterChange(0, { num: 6, den: 8 });
    project.bpm = 120;
    let clock = $state<number | null>(null);
    let following = $state(false);
    const seen: string[] = [];
    const f = makeFmt("de");
    const stop = $effect.root(() => {
      const view = transportPosition(project, () => 0, () => (following ? clock : project.bpm));
      $effect(() => {
        seen.push(view.dotted(f) ?? "-");
      });
    });
    flushSync();
    following = true;
    flushSync();
    clock = 90;
    flushSync();
    clock = 150;
    flushSync();
    following = false;
    flushSync();
    expect(seen).toEqual(["♩. = 80", "-", "♩. = 60", "♩. = 100", "♩. = 80"]);
    stop();
  });
});

// Die Transportzeile übergibt beim Folgen das Tempo der Clock (Quelltext; die Komponente braucht Audio und MIDI).
const bar = Object.values(import.meta.glob<string>("/src/ui/TransportBar.svelte", { query: "?raw", import: "default", eager: true }))[0];
describe("TransportBar: ♩. beim Folgen", () => {
  it("rechnet mit clockState.bpm statt dem Projekttempo", () => {
    expect(bar).toMatch(/transportPosition\(\s*project,[\s\S]*following \? clockState\.bpm : project\.bpm/);
  });
});
