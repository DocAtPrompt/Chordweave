import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeChord } from "../theory";

// Bearbeiten der Melodie per Tastatur und Maus; Eingabe-Dienst, Dienste und Toasts als Attrappen.
const h = vi.hoisted(() => ({
  input: { stepOn: false, recording: false, recKind: "chords" as "chords" | "melody" },
  calls: [] as string[],
  heard: [] as number[],
  toasts: [] as string[],
}));
vi.mock("../inputService.svelte", () => ({
  inputState: h.input,
  setStepCursor: (b: number) => h.calls.push(`cursor:${b}`),
  stepBack: () => h.calls.push("back"),
  stepRest: () => h.calls.push("rest"),
  setStepEntry: (on: boolean) => h.calls.push(`step:${on}`),
  stepLengthBeats: () => 0.5,
}));
vi.mock("../services.svelte", () => ({ exportBusy: () => false }));
vi.mock("./uiPreview", () => ({ previewMelodyPitch: (p: number) => void h.heard.push(p) }));
vi.mock("./toast.svelte", () => ({ showToast: (t: string) => h.toasts.push(t) }));

const { addNoteAt, addNoteInEmptyLane, clickLane, handleMelodyKey, melodyFocusIn, selectNote, selectedNote, setNoteLength } = await import("./melodyActions");
const { melodySel } = await import("./melodySelection.svelte");
const { ProjectStore, project } = await import("../store/project.svelte");
const { absoluteNotes } = await import("../store/melody");

type KeyMods = Partial<{
  shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean; code: string; repeat: boolean; defaultPrevented: boolean;
  target: unknown;
}>;
const key = (k: string, mods: KeyMods = {}) =>
  ({ key: k, code: mods.code ?? "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, repeat: false, defaultPrevented: false, target: null, ...mods }) as unknown as KeyboardEvent;
/** Ziel-Element (ohne DOM): `closest` findet einen Vorfahren mit eigener Pfeil-Bedienung, wenn owner ihn nennt. */
const inside = (owner: string | null) => ({ closest: (sel: string) => (owner && sel.split(",").some((x) => x.trim() === owner) ? {} : null) });
const notes = () => absoluteNotes(project.items).map((n) => `${n.start}/${n.beats}/${n.pitch}`);

beforeEach(() => {
  project.load(new ProjectStore().toData());
  project.insertAt(0, makeChord("C", "maj"), 4);
  project.insertAt(1, makeChord("G", "maj"), 4);
  project.replaceMelody(0, 8, [{ start: 0, beats: 1, pitch: 60, velocity: 90 }, { start: 2, beats: 2, pitch: 64, velocity: 90 }]);
  melodySel.start = null;
  Object.assign(h.input, { stepOn: false, recording: false, recKind: "chords" });
  h.calls = [];
  h.heard = [];
  h.toasts = [];
});

describe("Note auswählen und bearbeiten", () => {
  it("Auswahl hört die Note vor; ohne Auswahl wirken Pfeiltasten nicht auf die Melodie", () => {
    expect(handleMelodyKey(key("ArrowUp"))).toBe(false);
    selectNote(selectedNoteAt(2));
    expect(melodySel.start).toBe(2);
    expect(h.heard).toEqual([64]);
  });

  it("↑/↓ Halbton, ⇧↑ Oktave (je ein Verlaufsschritt, mit Vorhören)", () => {
    melodySel.start = 2;
    expect(handleMelodyKey(key("ArrowUp"))).toBe(true);
    expect(handleMelodyKey(key("ArrowUp", { shiftKey: true }))).toBe(true);
    expect(notes()).toEqual(["0/1/60", "2/2/77"]);
    expect(h.heard).toEqual([65, 77]);
    project.undo();
    expect(notes()).toEqual(["0/1/60", "2/2/65"]);
  });

  it("←/→ Länge, ⌥←/⌥→ Lage (die Auswahl folgt der Note)", () => {
    melodySel.start = 2;
    handleMelodyKey(key("ArrowLeft"));
    handleMelodyKey(key("ArrowRight", { altKey: true }));
    expect(notes()).toEqual(["0/1/60", "2.25/1.75/64"]);
    expect(melodySel.start).toBe(2.25);
    expect(selectedNote()?.beats).toBe(1.75);
  });

  it("Entf löscht, Escape hebt die Auswahl auf (ohne Änderung)", () => {
    melodySel.start = 0;
    expect(handleMelodyKey(key("Escape"))).toBe(true);
    expect(melodySel.start).toBeNull();
    expect(notes()).toHaveLength(2);
    melodySel.start = 0;
    expect(handleMelodyKey(key("Delete"))).toBe(true);
    expect(notes()).toEqual(["2/2/64"]);
    expect(melodySel.start).toBeNull();
  });

  it("verschwindet die Note (Rückgängig), gilt die Auswahl nicht mehr", () => {
    melodySel.start = 0;
    handleMelodyKey(key("ArrowRight", { altKey: true }));
    project.undo();
    expect(selectedNote()).toBeNull();
    expect(handleMelodyKey(key("ArrowUp"))).toBe(false);
    expect(melodySel.start).toBeNull();
  });

  it("während der Melodie-Aufnahme gesperrt", () => {
    Object.assign(h.input, { recording: true, recKind: "melody" });
    melodySel.start = 0;
    expect(handleMelodyKey(key("ArrowUp"))).toBe(true);
    expect(notes()).toEqual(["0/1/60", "2/2/64"]);
    expect(h.toasts).toHaveLength(1);
  });

  it("⌘-Kürzel gehen an die App", () => {
    melodySel.start = 0;
    expect(handleMelodyKey(key("z", { metaKey: true }))).toBe(false);
  });
});

describe("Maus in der Melodiespur", () => {
  it("Doppelklick setzt eine Note im Raster mit der Länge der Schritt-Eingabe und wählt sie", () => {
    addNoteAt(5.6, 67);
    expect(notes()).toEqual(["0/1/60", "2/2/64", "5.5/0.5/67"]);
    expect(melodySel.start).toBe(5.5);
    expect(h.heard).toEqual([67]);
  });

  it("Ende ziehen: neue Länge im Raster", () => {
    setNoteLength(0, 1.6);
    expect(notes()).toEqual(["0/1.5/60", "2/2/64"]);
  });

  it("Klick auf eine freie Stelle hebt auf; mit Schritt-Eingabe setzt er die Marke", () => {
    melodySel.start = 0;
    clickLane(3);
    expect(melodySel.start).toBeNull();
    expect(h.calls).toEqual([]);
    h.input.stepOn = true;
    clickLane(3);
    expect(h.calls).toEqual(["cursor:3"]);
  });
});

describe("Schritt-Eingabe per Tastatur", () => {
  it("Backspace = Rückschritt, 0 = Pause – nur mit Schritt-Eingabe und ohne ausgewählte Note", () => {
    expect(handleMelodyKey(key("Backspace"))).toBe(false);
    h.input.stepOn = true;
    expect(handleMelodyKey(key("Backspace"))).toBe(true);
    expect(handleMelodyKey(key("0", { code: "Digit0" }))).toBe(true);
    expect(handleMelodyKey(key("0", { code: "Numpad0" }))).toBe(true);
    expect(handleMelodyKey(key("1", { code: "Digit1" }))).toBe(false);
    expect(h.calls).toEqual(["back", "rest", "rest"]);
    // mit ausgewählter Note löscht Backspace die Note
    melodySel.start = 0;
    handleMelodyKey(key("Backspace"));
    expect(h.calls).toEqual(["back", "rest", "rest"]);
    expect(notes()).toEqual(["2/2/64"]);
  });

  it("Esc beendet die Schritt-Eingabe (wie „Fertig“); eine ausgewählte Note geht vor", () => {
    expect(handleMelodyKey(key("Escape"))).toBe(false);
    h.input.stepOn = true;
    melodySel.start = 0;
    expect(handleMelodyKey(key("Escape"))).toBe(true);
    expect(melodySel.start).toBeNull();
    expect(h.calls).toEqual([]);
    expect(handleMelodyKey(key("Escape"))).toBe(true);
    expect(h.calls).toEqual(["step:false"]);
    // mit Modifikator nicht
    h.calls = [];
    expect(handleMelodyKey(key("Escape", { shiftKey: true }))).toBe(false);
    expect(h.calls).toEqual([]);
  });
});

describe("Bearbeiten löscht nie eine andere Note", () => {
  it("→ an einer legato folgenden Note verlängert nicht, ⌥→ verschiebt nicht; nichts geht verloren", () => {
    project.replaceMelody(0, 8, [{ start: 0, beats: 1, pitch: 60, velocity: 90 }, { start: 1, beats: 1, pitch: 62, velocity: 90 }]);
    melodySel.start = 0;
    expect(handleMelodyKey(key("ArrowRight"))).toBe(true);
    expect(handleMelodyKey(key("ArrowRight", { altKey: true }))).toBe(true);
    expect(notes()).toEqual(["0/1/60", "1/1/62"]);
  });
  it("Ende ziehen: höchstens bis zur nächsten Note bzw. zum Ende der Folge", () => {
    setNoteLength(0, 3);
    expect(notes()).toEqual(["0/2/60", "2/2/64"]);
    setNoteLength(2, 9);
    expect(notes()).toEqual(["0/2/60", "2/6/64"]);
    expect(project.items).toHaveLength(2);
  });
  it("Doppelklick-Länge höchstens bis zum Ende der Folge, ohne N.C.; dahinter keine Note", () => {
    addNoteAt(7.75, 70);
    expect(notes()).toEqual(["0/1/60", "2/2/64", "7.75/0.25/70"]);
    addNoteAt(9, 70);
    expect(notes()).toHaveLength(3);
    expect(project.items).toHaveLength(2);
  });
});

describe("Tastenwiederholung: eine Folge ein Verlaufsschritt", () => {
  it("gehaltenes ↑ ändert schrittweise, ein Rückgängig stellt alles her, vorgehört wird nur der letzte Ton", () => {
    vi.useFakeTimers();
    try {
      melodySel.start = 2;
      handleMelodyKey(key("ArrowUp"));
      handleMelodyKey(key("ArrowUp", { repeat: true }));
      handleMelodyKey(key("ArrowUp", { repeat: true }));
      handleMelodyKey(key("ArrowUp", { repeat: true }));
      expect(notes()).toEqual(["0/1/60", "2/2/68"]);
      vi.advanceTimersByTime(500);
      expect(h.heard).toEqual([65, 68]);
      project.undo();
      expect(notes()).toEqual(["0/1/60", "2/2/64"]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("eine andere Bearbeitung bzw. ein fremder Verlaufsschritt beginnt einen neuen Schritt", () => {
    melodySel.start = 2;
    handleMelodyKey(key("ArrowUp"));
    handleMelodyKey(key("ArrowLeft"));
    handleMelodyKey(key("ArrowLeft", { repeat: true }));
    expect(notes()).toEqual(["0/1/60", "2/1.5/65"]);
    project.undo();
    expect(notes()).toEqual(["0/1/60", "2/2/65"]);
    project.undo();
    expect(notes()).toEqual(["0/1/60", "2/2/64"]);
  });
});

describe("Pfeiltasten nicht doppelt", () => {
  it("Fokus im Zirkel, in der Reiterleiste, in Menüs, Auswahllisten, Reglern: keine Wirkung auf die Melodie", () => {
    melodySel.start = 2;
    for (const owner of ['[role="tablist"]', '[role="menu"]', "[data-ring]", "select", "input", '[role="listbox"]']) {
      expect(handleMelodyKey(key("ArrowUp", { target: inside(owner) }))).toBe(false);
    }
    expect(handleMelodyKey(key("ArrowUp", { defaultPrevented: true }))).toBe(false);
    expect(notes()).toEqual(["0/1/60", "2/2/64"]);
    expect(handleMelodyKey(key("ArrowUp", { target: inside(null) }))).toBe(true);
    expect(notes()).toEqual(["0/1/60", "2/2/65"]);
  });
  it("Fokus auf ein Element mit eigener Pfeil-Bedienung hebt die Notenauswahl auf", () => {
    melodySel.start = 2;
    melodyFocusIn({ target: inside("button") } as unknown as FocusEvent);
    expect(melodySel.start).toBe(2);
    melodyFocusIn({ target: inside("[data-ring]") } as unknown as FocusEvent);
    expect(melodySel.start).toBeNull();
  });
  it("Umschalt+0 löst keine Pause aus", () => {
    h.input.stepOn = true;
    expect(handleMelodyKey(key("=", { code: "Digit0", shiftKey: true }))).toBe(false);
    expect(h.calls).toEqual([]);
  });
});

function selectedNoteAt(start: number) {
  return absoluteNotes(project.items).find((n) => n.start === start) ?? null;
}

// Doppelklick in die leere Melodiespur: setzt wie in einer Spur mit Melodie eine Note im Notenwert – die Tonhöhe nach
// der Höhe in der Zeile über der Standardlage (oben C5, unten C4), solange Akkorde da sind; hinter dem Ende nichts.
const timelineSrc = Object.values(import.meta.glob<string>("/src/ui/Timeline.svelte", { query: "?raw", import: "default", eager: true }))[0];
describe("Doppelklick in die leere Melodiespur", () => {
  beforeEach(() => {
    project.replaceMelody(0, 8, []);
  });
  it("Note an der Rasterstelle, Tonhöhe aus der Höhe in der Zeile, ausgewählt", () => {
    addNoteInEmptyLane(1.1, 0, 24);
    expect(notes()).toEqual(["1/0.5/72"]);
    expect(melodySel.start).toBe(1);
    addNoteInEmptyLane(3, 23, 24);
    expect(notes()).toEqual(["1/0.5/72", "3/0.5/60"]);
  });
  it("ohne Akkorde bzw. hinter dem Ende keine Note", () => {
    addNoteInEmptyLane(9, 0, 24);
    expect(notes()).toEqual([]);
  });
  it("die leere Zeile der Timeline ruft ihn beim Doppelklick; „+ Melodie“ selbst nicht", () => {
    expect(timelineSrc).toMatch(/class="lane-empty"[^>]*ondblclick=\{onEmptyLaneDouble\}/);
    expect(timelineSrc).toMatch(/addNoteInEmptyLane\(/);
    expect(timelineSrc).toMatch(/class="add-melody[^>]*ondblclick=\{\(e\) => e\.stopPropagation\(\)\}/);
  });
});

