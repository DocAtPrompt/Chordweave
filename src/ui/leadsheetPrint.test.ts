import { beforeEach, describe, expect, it, vi } from "vitest";
import { chordKey, makeChord } from "../theory";

// Druck-Ablauf ohne Browser: Svelte-mount, Dienste und Store als Attrappen, ein minimales Dokument.
const h = vi.hoisted(() => {
  const state = {
    items: [] as { id: string; chord: unknown; beats: number }[],
    grips: new Map<string, string>(),
    mounted: [] as { props: Record<string, unknown> }[],
    vexflow: null as null | { resolve: (v: unknown) => void },
    titleAtPrint: "",
    busy: false,
    /** Reihenfolge von Druckvorbereitung und window.print. */
    calls: [] as string[],
    printError: null as Error | null,
    /** Desktop-App: window.print() liefert ein Promise (Fenster-Sheet, blockiert nicht, kein afterprint). */
    printPromise: null as Promise<void> | null,
  };
  return { state };
});

vi.mock("svelte", () => ({
  mount: (_c: unknown, opts: { props: { onReady: () => void } & Record<string, unknown> }) => {
    h.state.mounted.push(opts);
    opts.props.onReady();
    return {};
  },
  unmount: () => {},
}));
vi.mock("./LeadsheetPage.svelte", () => ({ default: {} }));
vi.mock("../i18n/locale.svelte", () => ({ t: (k: string) => k }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));
vi.mock("./uiSettings.svelte", () => ({
  uiSettings: { leadsheet: { notation: "slashes", analysis: true, grips: "guitar" }, leftHanded: false, view: { sideTab: "suggest" } },
}));
vi.mock("./vexflow", () => ({
  loadVexFlow: () =>
    h.state.vexflow ? new Promise((resolve) => (h.state.vexflow = { resolve })) : Promise.resolve({ vf: true }),
}));
vi.mock("../services.svelte", () => ({
  exportItems: () => h.state.items,
  exportKey: (range: string) => (range === "loop" ? { tonic: "G", scale: "major" } : { tonic: "C", scale: "major" }),
  exportMeter: (range: string) => (range === "loop" ? { num: 6, den: 8 } : { num: 4, den: 4 }),
  exportBusy: () => h.state.busy,
  recordingBusy: () => false,
  prepareForPrint: () => h.state.calls.push("prepare"),
}));
vi.mock("../store/project.svelte", async () => {
  const { chordKey: key, displayChord } = await import("../theory");
  return {
    project: {
      name: "Herbstlied",
      key: { tonic: "C", scale: "major" },
      bpm: 100,
      meter: { num: 4, den: 4 },
      gripFor: (chord: Parameters<typeof displayChord>[0]) => h.state.grips.get(key(displayChord(chord))) ?? null,
    },
  };
});

class FakeEl {
  id = "";
  attrs = new Map<string, string>();
  classList = { add: () => {}, remove: () => {} };
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  remove() { doc.nodes = doc.nodes.filter((n) => n !== this); }
}
const doc = {
  title: "Chordweave",
  nodes: [] as FakeEl[],
  createElement: () => new FakeEl(),
  body: { append: (el: FakeEl) => doc.nodes.push(el) },
  getElementById: (id: string) => doc.nodes.find((n) => n.id === id) ?? null,
  documentElement: { classList: { add: () => {}, remove: () => {} } },
  fonts: { ready: Promise.resolve() },
};
const listeners = new Map<string, () => void>();
const win = {
  addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
  removeEventListener: (type: string, fn: () => void) => {
    if (listeners.get(type) === fn) listeners.delete(type);
  },
  print: () => {
    h.state.calls.push("print");
    h.state.titleAtPrint = doc.title;
    if (h.state.printError) throw h.state.printError;
    return h.state.printPromise ?? undefined;
  },
};
Object.assign(globalThis, { document: doc, window: win });

const { openLeadsheet, closeLeadsheet } = await import("./leadsheetPrint");
const { ui } = await import("./uiState.svelte");

const C = makeChord("C", "maj");

beforeEach(() => {
  closeLeadsheet();
  h.state.items = [{ id: "a", chord: C, beats: 4 }];
  h.state.grips = new Map([[chordKey(C), "x35553"]]);
  h.state.mounted = [];
  h.state.vexflow = null;
  h.state.busy = false;
  h.state.calls = [];
  h.state.printError = null;
  h.state.printPromise = null;
  listeners.clear();
  doc.title = "Chordweave";
});

describe("openLeadsheet", () => {
  it("Druck: Dokumenttitel = Projektname, danach wiederhergestellt; Container für Screenreader verborgen", async () => {
    await openLeadsheet("all");
    expect(h.state.titleAtPrint).toBe("Herbstlied");
    expect(doc.nodes[0].attrs.get("aria-hidden")).toBe("true");
    listeners.get("afterprint")!();
    expect(doc.title).toBe("Chordweave");
    expect(doc.nodes).toEqual([]);
  });

  it("gemerkte Griffe werden beim Öffnen aufgelöst (echter Schnappschuss)", async () => {
    await openLeadsheet("all");
    const data = h.state.mounted[0].props.data as { grips: ReadonlyMap<string, string> };
    h.state.grips.set(chordKey(C), "8-10-10-9-8-8"); // spätere Griffwahl im Projekt
    expect([...data.grips]).toEqual([[chordKey(C), "x35553"]]);
  });

  it("Schnappschuss mit Tonartwechseln: Tonart am Bereichsanfang, Wechsel an den Akkorden", async () => {
    h.state.items = [
      { id: "a", chord: makeChord("D", "7"), beats: 4 },
      { id: "b", chord: makeChord("C", "maj"), beats: 4, key: { tonic: "C", scale: "major" } } as (typeof h.state.items)[number],
    ];
    await openLeadsheet("loop", "preview");
    const data = h.state.mounted[0].props.data as { key: { tonic: string }; items: { key?: { tonic: string } }[] };
    expect(data.key.tonic).toBe("G");
    expect(data.items[1].key?.tonic).toBe("C");
  });

  it("Schnappschuss mit Taktarten: Taktart am Bereichsanfang, Wechsel an den Akkorden", async () => {
    h.state.items = [
      { id: "a", chord: makeChord("D", "7"), beats: 3 },
      { id: "b", chord: makeChord("C", "maj"), beats: 3.5, meter: { num: 7, den: 8 } } as (typeof h.state.items)[number],
    ];
    await openLeadsheet("loop", "preview");
    const data = h.state.mounted[0].props.data as { meter: { num: number; den: number }; items: { meter?: { num: number } }[] };
    expect(data.meter).toEqual({ num: 6, den: 8 });
    expect(data.items[1].meter?.num).toBe(7);
    expect("beatsPerBar" in data).toBe(false);
  });

  it("während der Vorbereitung ist ein zweiter Aufruf wirkungslos (auch über den Dev-Weg)", async () => {
    h.state.vexflow = { resolve: () => {} }; // VexFlow lädt noch
    const first = openLeadsheet("all", "preview");
    await Promise.resolve();
    await openLeadsheet("all", "preview"); // kehrt sofort zurück
    expect(h.state.mounted).toHaveLength(0);
    const loading = h.state.vexflow;
    h.state.vexflow = null;
    loading.resolve({ vf: true });
    await first;
    expect(h.state.mounted).toHaveLength(1);
    await openLeadsheet("all", "preview"); // danach wieder möglich
    expect(h.state.mounted).toHaveLength(2);
  });

  it("vor window.print werden Live-Spiel, Wiedergabe und Vorhören beendet (Druckdialog blockiert den Hauptthread)", async () => {
    await openLeadsheet("all");
    expect(h.state.calls).toEqual(["prepare", "print"]);
  });

  it("Vorschau (Dev) bereitet keinen Druck vor", async () => {
    await openLeadsheet("all", "preview");
    expect(h.state.calls).toEqual([]);
  });

  it("wirft window.print, wird aufgeräumt und der Fehler weitergereicht", async () => {
    h.state.printError = new Error("Drucken nicht möglich");
    await expect(openLeadsheet("all")).rejects.toThrow("Drucken nicht möglich");
    expect(doc.nodes).toEqual([]);
    expect(doc.title).toBe("Chordweave");
    expect(listeners.has("afterprint")).toBe(false);
    // danach wieder möglich
    h.state.printError = null;
    await openLeadsheet("all");
    expect(h.state.mounted).toHaveLength(2);
  });

  it("während des WAV-Exports gesperrt", async () => {
    h.state.busy = true;
    await openLeadsheet("all");
    expect(h.state.mounted).toHaveLength(0);
  });

  it("Desktop-App (Druck als Sheet): bis zum Aufräumen „Druck offen“, zweiter Aufruf wirkungslos, kein afterprint", async () => {
    h.state.printPromise = Promise.resolve();
    await openLeadsheet("all");
    expect(ui.printing).toBe(true);
    expect(listeners.has("afterprint")).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    // „Leadsheet drucken“ noch einmal, während das Sheet offen ist: die Druckseite bleibt.
    await openLeadsheet("all");
    expect(h.state.mounted).toHaveLength(1);
    expect(doc.nodes).toHaveLength(1);
    // Nächste Bedienung nach dem Schließen des Sheets räumt auf.
    listeners.get("pointerdown")!();
    expect(doc.nodes).toEqual([]);
    expect(ui.printing).toBe(false);
    await openLeadsheet("all");
    expect(h.state.mounted).toHaveLength(2);
  });
});
