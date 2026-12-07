import { describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { makeChord, voiceChord, type Chord, type Quality } from "../theory";
import { parseProject, serializeProject } from "../persistence/projectFile";

// Laufzeit-Test (Projekt „client“): Rückfrage, Rufzeichen und Entwurf reagieren wirklich (echte `$state`-Proxys und
// Effekte, wie in App.svelte, Timeline.svelte und Inspector.svelte). Dienste als Attrappe (kein Audio).
vi.mock("../services.svelte", () => ({
  exportBusy: () => false,
  inputLock: { recording: false },
  stopTemplatePreview: () => {},
  templatePreview: { id: null },
}));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { ui, migrationOpen, anyDialogOpen } = await import("./uiState.svelte");
const { closeMigration, openMigration } = await import("./voiceActions");
const { openSuggestion, suggestionsByIndex } = await import("./voiceDialogs");
const { project, ProjectStore } = await import("../store/project.svelte");

const ch = (t: string, extra: Partial<Chord> = {}): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality, extra);
};

function legacyData() {
  const data = new ProjectStore().toData();
  const items = ["C", "G", "A:m"].map((t, i) => ({ id: `i${i}`, chord: ch(t), beats: 4 }));
  const { voiceLeading: _v, autoRevoice: _a, ...rest } = JSON.parse(serializeProject({ ...data, items }));
  const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: true }));
  if (!r.ok) throw new Error("ungültig");
  return r.data;
}

/** Zählt Läufe eines Effekts über fn und merkt den letzten Wert. */
function watch<T>(fn: () => T) {
  let runs = 0;
  let value: T | undefined;
  const stop = $effect.root(() => {
    $effect(() => {
      value = fn();
      runs++;
    });
  });
  flushSync();
  return { runs: () => runs, value: () => value as T, stop };
}

describe("Rückfrage-Ablauf", () => {
  it("öffnet beim Laden eines alten Projekts, schließt mit der Antwort; Dialog sperrt die App", () => {
    project.load(new ProjectStore().toData());
    ui.migrateOpen = false;
    const open = watch(() => [migrationOpen(), anyDialogOpen()]);
    expect(open.value()).toEqual([false, false]);
    project.load(legacyData());
    flushSync();
    expect(open.value()).toEqual([true, true]);
    closeMigration(false);
    flushSync();
    expect(open.value()).toEqual([false, false]);
    openMigration();
    flushSync();
    expect(open.value()).toEqual([true, true]);
    closeMigration(true);
    flushSync();
    expect(open.value()).toEqual([false, false]);
    expect(project.legacyVoicing).toBe(false);
    // Rückgängig: alte Darstellung, aber keine erneute Rückfrage
    project.undo();
    flushSync();
    expect(project.legacyVoicing).toBe(true);
    expect(open.value()).toEqual([false, false]);
    open.stop();
  });
});

describe("Rufzeichen-Zustand", () => {
  it("Rufzeichen und offenes Fenster folgen Vorschlägen, Ablehnen, Übernehmen und Folgeänderungen", () => {
    project.load(new ProjectStore().toData());
    project.insertMany(["C", "G", "A:m", "F"].map((t) => ch(t)), [4, 4, 4, 4], "append");
    const marks = watch(() => [...suggestionsByIndex(project.bassSuggestions).keys()]);
    expect(marks.value()).toEqual([1]);
    const s = project.bassSuggestions[0];
    let ref: { index: number; key: string } | null = { index: s.index, key: s.key };
    const popup = watch(() => openSuggestion(project.bassSuggestions, ref)?.index ?? null);
    expect(popup.value()).toBe(1);
    // Ablehnen: Rufzeichen weg, Fenster gilt nicht mehr; Rückgängig bringt beides zurück
    project.rejectBassSuggestion(1);
    flushSync();
    expect(marks.value()).toEqual([]);
    expect(popup.value()).toBeNull();
    project.undo();
    flushSync();
    expect(marks.value()).toEqual([1]);
    expect(popup.value()).toBe(1);
    // Übernehmen: Bass B, festgenagelt, kein Rufzeichen mehr
    project.acceptBassSuggestion(1);
    flushSync();
    expect(voiceChord(project.items[1].chord!)[0] % 12).toBe(11);
    expect(project.items[1].chord!.pinned).toBe(true);
    expect(marks.value()).toEqual([]);
    project.undo();
    flushSync();
    // anderer Nachfolger: der alte Vorschlag (Schlüssel) gilt nicht mehr
    project.remove(project.items[2].id);
    project.insertAt(2, ch("E:m"));
    flushSync();
    expect(popup.value()).toBeNull();
    ref = null;
    marks.stop();
    popup.stop();
  });
});

describe("Entwurf im Inspektor (Vorschau = Ergebnis)", () => {
  it("klingt wie beim Einfügen und folgt Folge und Entwurf", () => {
    project.load(new ProjectStore().toData());
    project.insertMany(["C", "G"].map((t) => ch(t)), [4, 4], "append");
    project.select(null);
    project.draft = ch("A:m");
    const draft = watch(() => voiceChord(project.draftVoiced));
    const first = draft.value();
    expect(first[0] % 12).toBe(9);
    const runs = draft.runs();
    project.append(ch("E:m"));
    flushSync();
    expect(draft.runs()).toBeGreaterThan(runs);
    project.draft = ch("F");
    flushSync();
    expect(draft.value()[0] % 12).toBe(5);
    draft.stop();
  });
});
