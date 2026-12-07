import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Ohne DOM: ein fokussiertes Eingabefeld als Attrappe, dessen blur() wie im Browser sofort „change“ auslöst (der
// Projektname bzw. das BPM-Feld übernimmt erst dann). Die Dienste schreiben mit, in welcher Reihenfolge sie laufen.
const h = vi.hoisted(() => ({ log: [] as string[] }));

vi.mock("../services.svelte", () => ({
  saveProject: async (asNew: boolean) => void h.log.push(`save:${asNew}`),
  saveAutosaveNow: () => void h.log.push("autosave"),
  releaseForExit: () => void h.log.push("release"),
}));

class FakeElement {
  blur(): void {
    // Wie im Browser: change feuert synchron beim Verlassen; der Store übernimmt den Wert.
    h.log.push("change");
  }
  closest(selector: string): FakeElement | null {
    return selector.includes("input") ? this : null;
  }
}

const g = globalThis as unknown as { HTMLElement?: unknown; document?: unknown };

beforeEach(() => {
  h.log.length = 0;
  g.HTMLElement = FakeElement;
  g.document = { activeElement: new FakeElement() };
});

afterEach(() => {
  delete g.HTMLElement;
  delete g.document;
});

describe("Offene Eingabe übernehmen", () => {
  it("Speichern: erst das Feld verlassen, dann speichern", async () => {
    const { saveWithPendingInput } = await import("./commands");
    await saveWithPendingInput(false);
    expect(h.log).toEqual(["change", "save:false"]);
  });

  it("Beenden: erst das Feld verlassen, dann Autosave sofort schreiben, dann Töne lösen", async () => {
    const { prepareExit } = await import("./commands");
    await prepareExit();
    expect(h.log).toEqual(["change", "autosave", "release"]);
  });

  it("Beenden ohne fokussiertes Feld schreibt den Autosave trotzdem", async () => {
    g.document = { activeElement: null };
    const { prepareExit } = await import("./commands");
    await prepareExit();
    expect(h.log).toEqual(["autosave", "release"]);
  });
});
