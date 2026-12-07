import { describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";

// Laufzeit-Test (Projekt „client“): Auswahl und Bearbeiten in der Melodiespur sind reaktiv – die Spur (Auswahl, Balken)
// folgt Doppelklick, Pfeiltasten, Escape und Rückgängig. Eingabe-Dienst, Dienste und Toasts als Attrappen.
const h = vi.hoisted(() => ({ input: { stepOn: false, recording: false, recKind: "chords" } }));
vi.mock("../inputService.svelte", () => ({
  inputState: h.input,
  setStepCursor: () => {},
  stepBack: () => {},
  stepRest: () => {},
  stepLengthBeats: () => 1,
}));
vi.mock("../services.svelte", () => ({ exportBusy: () => false }));
vi.mock("./uiPreview", () => ({ previewMelodyPitch: () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { addNoteAt, handleMelodyKey } = await import("./melodyActions");
const { melodySel } = await import("./melodySelection.svelte");
const { ProjectStore, project } = await import("../store/project.svelte");

const key = (k: string) => ({ key: k, code: "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false }) as KeyboardEvent;

describe("Melodiespur: Auswahl und Balken reaktiv", () => {
  it("Doppelklick wählt die neue Note, ↑ ändert den Balken, Escape hebt auf, Rückgängig nimmt die Note weg", () => {
    project.load(new ProjectStore().toData());
    project.insertAt(0, makeChord("C", "maj"), 4);
    const seen: { selected: number | null; pitches: string }[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push({ selected: melodySel.start, pitches: project.melody.map((n) => n.pitch).join(",") });
      });
    });
    flushSync();
    addNoteAt(1.1, 64);
    flushSync();
    handleMelodyKey(key("ArrowUp"));
    flushSync();
    handleMelodyKey(key("Escape"));
    flushSync();
    project.undo();
    project.undo();
    flushSync();
    stop();
    expect(seen).toEqual([
      { selected: null, pitches: "" },
      { selected: 1, pitches: "64" },
      { selected: 1, pitches: "65" },
      { selected: null, pitches: "65" },
      { selected: null, pitches: "" },
    ]);
  });
});
