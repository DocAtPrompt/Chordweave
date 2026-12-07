import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { leadSequence, makeChord, type Chord, type Quality } from "../theory";
import { ProjectStore } from "./project.svelte";
import { restartDependencies } from "../ui/restartWatch.svelte";

// Laufzeit-Test (Projekt „client“): automatisch nachführen, Bass-Vorschläge als Ableitung und Neustart der Wiedergabe
// nur bei Klangänderung – mit echten `$state`-Proxys und Effekten.
const ch = (t: string): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality);
};

function setup() {
  const project = new ProjectStore();
  project.insertMany(["C", "G", "A:m", "F"].map(ch), [4, 4, 4, 4], "append");
  project.select(null);
  let runs = 0;
  let suggestionRuns = 0;
  let shown: number[] = [];
  const stop = $effect.root(() => {
    const deps = restartDependencies(project);
    $effect(() => {
      deps();
      runs++;
    });
    $effect(() => {
      shown = project.bassSuggestions.map((s) => s.index);
      suggestionRuns++;
    });
  });
  flushSync();
  /** Läufe des Neustart-Effekts nach der Änderung. */
  const after = (change: () => void): number => {
    const before = runs;
    change();
    flushSync();
    return runs - before;
  };
  return { project, after, stop, shown: () => shown, suggestionRuns: () => suggestionRuns };
}

describe("Stimmführung mit Effekten", () => {
  it("Ablehnen eines Vorschlags, Stilwechsel ohne Nachführen, Festnageln lösen: kein Neustart", () => {
    const { project, after, stop, shown } = setup();
    expect(shown()).toEqual([1]);
    expect(after(() => project.rejectBassSuggestion(1))).toBe(0);
    expect(shown()).toEqual([]);
    expect(after(() => project.setVoiceLeading("classical"))).toBe(0);
    expect(after(() => project.setOctave(project.items[0].id, 3))).toBe(1);
    expect(after(() => project.unpin(project.items[0].id))).toBe(0);
    expect(after(() => project.undo())).toBe(0);
    expect(after(() => project.undo())).toBe(1);
    stop();
  });

  it("Rufzeichen-Ableitung: Vorschlag erscheint wieder, wenn sich der Kontext ändert; verschwindet nach Übernehmen", () => {
    const { project, after, stop, shown } = setup();
    project.rejectBassSuggestion(1);
    flushSync();
    expect(shown()).toEqual([]);
    project.select(project.items[2].id);
    expect(after(() => project.setCurrent({ ...$state.snapshot(project.items[2].chord!), quality: "m7" }))).toBe(1);
    expect(shown()).toContain(1);
    expect(after(() => project.acceptBassSuggestion(1))).toBe(1);
    expect(shown()).not.toContain(1);
    expect(project.items[1].chord!.pinned).toBe(true);
    stop();
  });

  it("automatisch nachführen: Einschalten führt sofort (ein Neustart), danach jede Änderung in einem Schritt", () => {
    const { project, after, stop } = setup();
    const snap = () => project.items.map((i) => $state.snapshot(i.chord) as Chord);
    // Tonart je Akkord wie der Store (`chordKeys`)
    const inC = (cs: Chord[]) => ({ keys: cs.map(() => ({ tonic: "C", scale: "major" as const })) });
    const before = snap();
    const led = leadSequence(before, "jazzPop", inC(before));
    const changes = led.some((c, i) => JSON.stringify(c) !== JSON.stringify(before[i]));
    expect(after(() => project.setAutoRevoice(true))).toBe(changes ? 1 : 0);
    expect(snap()).toEqual(led);
    project.setOctave(project.items[3].id, 5);
    flushSync();
    expect(after(() => project.append(ch("E:7")))).toBe(1);
    expect(snap()).toEqual(leadSequence(snap(), "jazzPop", inC(snap())));
    expect(project.items[3].chord).toMatchObject({ octave: 5, pinned: true });
    // Rückgängig nimmt Anfügen und Nachführen zusammen zurück
    expect(after(() => project.undo())).toBe(1);
    expect(project.items).toHaveLength(4);
    // Stilwechsel mit Nachführen ändert den Klang
    const classical = leadSequence(snap(), "classical", inC(snap()));
    const differs = classical.some((c, i) => JSON.stringify(c) !== JSON.stringify(snap()[i]));
    expect(after(() => project.setVoiceLeading("classical"))).toBe(differs ? 1 : 0);
    expect(snap()).toEqual(classical);
    stop();
  });

  it("Bass-Vorschläge: Ziehen an der Länge (jede Zeigerbewegung) rechnet nicht neu; Akkordänderung schon", () => {
    const { project, stop } = setup();
    const first = project.bassSuggestions;
    expect(first.map((s) => s.index)).toEqual([1]);
    project.resize(project.items[2].id, 2);
    flushSync();
    expect(project.bassSuggestions).toBe(first);
    project.select(project.items[2].id);
    project.setCurrent({ ...($state.snapshot(project.items[2].chord) as Chord), quality: "m7" });
    flushSync();
    expect(project.bassSuggestions).not.toBe(first);
    stop();
  });
});
