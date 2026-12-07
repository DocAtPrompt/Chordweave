import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeChord, type Chord, type Quality } from "../theory";

// N.C. in Palette und Zirkel; Dienste und Toasts als Attrappen.
const h = vi.hoisted(() => ({ previews: [] as unknown[] }));
vi.mock("./uiPreview", () => ({ previewChord: async (c: unknown) => void h.previews.push(c), resumeAfterPlace: async () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { appendNc, pickChord, placeChord } = await import("./ncActions");
const { melodySel } = await import("./melodySelection.svelte");
const { ProjectStore, project } = await import("../store/project.svelte");

const ch = (t: string): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality);
};
const names = () => project.items.map((i) => `${i.chord ? i.chord.root : "N.C."}:${i.beats}`);

/** Singleton-Projekt mit Elementen ("nc" = N.C.), je 4 Schläge. */
function setup(s: string): void {
  project.load(new ProjectStore().toData());
  s.split(" ").forEach((t, i) => (t === "nc" ? project.insertNc(i, 4) : project.insertAt(i, ch(t), 4)));
  project.select(null);
  h.previews = [];
}

beforeEach(() => setup("C nc nc G"));

describe("Palette und Zirkel mit gewähltem N.C.", () => {
  it("Klick: Entwurf und Vorhören, das N.C. bleibt gewählt; Doppelklick füllt es", () => {
    const nc = project.items[1].id;
    project.select(nc);
    melodySel.start = 2;
    pickChord(ch("A:m"), 1);
    expect(project.selectedId).toBe(nc);
    expect(melodySel.start).toBeNull();
    expect(h.previews).toHaveLength(1);
    placeChord(ch("A:m"));
    expect(names()).toEqual(["C:4", "A:4", "N.C.:4", "G:4"]);
    expect(project.selectedId).toBe(nc);
  });

  it("ohne N.C.: Klick hebt die Auswahl auf, Doppelklick hängt an", () => {
    project.select(project.items[0].id);
    pickChord(ch("F"), 1);
    expect(project.selectedId).toBeNull();
    pickChord(ch("F"), 2);
    expect(h.previews).toHaveLength(1); // beim Doppelklick nicht ein zweites Mal
    placeChord(ch("F"));
    expect(names()).toEqual(["C:4", "N.C.:4", "N.C.:4", "G:4", "F:4"]);
  });

  it("Eintrag „N.C.“: leerer Platz am Ende, ein Takt", () => {
    appendNc();
    expect(names()).toEqual(["C:4", "N.C.:4", "N.C.:4", "G:4", "N.C.:4"]);
    expect(project.selectedIsNc).toBe(true);
  });
});

