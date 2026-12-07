import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Vorlagen/Generator serverseitig gerendert (kein DOM, kein Klang): Einfügeart oben im Dialog, je Zeile nur ▶ und
// „Einfügen“.
vi.mock("../services.svelte", () => ({
  exportState: { rendering: false }, isPreviewing: () => false, stopTemplatePreview: () => {}, togglePlayItems: () => {},
}));

const { default: LibraryDialog } = await import("./LibraryDialog.svelte");
const { project, defaultProjectData } = await import("../store/project.svelte");
const { ui } = await import("./uiState.svelte");
const { makeChord } = await import("../theory");

function load(withNc = false) {
  const items = ["C", "F", "G"].map((r, i) => ({ id: `c${i}`, chord: makeChord(r, "maj", { split: true }), beats: 4 }));
  if (withNc) items.splice(1, 0, { id: "nc", chord: null as never, beats: 8 });
  project.load({ ...defaultProjectData(), items });
}

/** Umschalter der Einfügeart: [Beschriftung, gedrückt, ausgegraut]. */
function modes(body: string): [string, boolean, boolean][] {
  const group = body.slice(body.indexOf('aria-labelledby="library-mode"'));
  return [...group.slice(0, group.indexOf("</div>")).matchAll(/<button([^>]*)>([^<]+)</g)].map((m) => [m[2], m[1].includes('aria-pressed="true"'), m[1].includes("disabled")]);
}

describe("Vorlagen und Generator: Einfügeart", () => {
  it("ohne Auswahl: „ans Ende“ vorgewählt, „nach der Auswahl“ ausgegraut", () => {
    load();
    project.select(null);
    ui.libraryOpen = true;
    ui.libraryTab = "templates";
    const { body } = render(LibraryDialog);
    expect(modes(body)).toEqual([["ans Ende", true, false], ["nach der Auswahl", false, true], ["Timeline ersetzen", false, false]]);
  });

  it("mit Auswahl: „nach der Auswahl“ vorgewählt", () => {
    load();
    project.select("c1");
    ui.libraryOpen = true;
    const { body } = render(LibraryDialog);
    expect(modes(body)).toEqual([["ans Ende", false, false], ["nach der Auswahl", true, false], ["Timeline ersetzen", false, false]]);
  });

  it("Auswahl beginnt mit einem N.C.: die Art heißt „N.C. füllen“", () => {
    load(true);
    project.select("nc");
    ui.libraryOpen = true;
    const { body } = render(LibraryDialog);
    expect(modes(body).map((m) => m[0])).toEqual(["ans Ende", "N.C. füllen", "Timeline ersetzen"]);
    expect(modes(body)[1][1]).toBe(true);
    expect(body).toContain("Vorhören wie eingefügt (in den N.C.-Plätzen, mit der Melodie)");
  });

  it("je Vorlage nur ▶ und „Einfügen“ (keine drei Knöpfe mehr)", () => {
    load();
    project.select(null);
    ui.libraryOpen = true;
    ui.libraryTab = "templates";
    const { body } = render(LibraryDialog);
    const items = body.split('<li class="item').slice(1);
    expect(items.length).toBeGreaterThan(10);
    for (const li of items.slice(0, 5)) {
      const labels = [...li.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
      expect(labels.length).toBe(2);
      expect(labels[0]).toMatch(/ vorhören$/);
      expect(labels[1]).toMatch(/ einfügen$/);
    }
    expect(body).not.toContain("Anhängen");
    expect(body).not.toContain("Nach Auswahl einfügen");
  });

  it("Generator: dieselbe Einfügeart, je Variante ▶ und „Einfügen“", () => {
    load();
    project.select("c0");
    ui.libraryOpen = true;
    ui.libraryTab = "generator";
    const { body } = render(LibraryDialog);
    ui.libraryTab = "templates";
    expect(modes(body)[1]).toEqual(["nach der Auswahl", true, false]);
    const items = body.split('<li class="item').slice(1);
    expect(items.length).toBe(3);
    for (const li of items) expect([...li.matchAll(/aria-label="Variante \d+ (vorhören|einfügen)"/g)].map((m) => m[1])).toEqual(["vorhören", "einfügen"]);
    ui.libraryOpen = false;
  });
});
