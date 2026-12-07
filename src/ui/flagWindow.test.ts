import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { makeChord, type Key } from "../theory";
import type { Meter } from "../meter";

// Fähnchen-Fenster (Tonart, Taktart) und „Auswahl transponieren …“ („Tonart ab hier …“/„Taktart ab hier …“)
// serverseitig gerendert; Toasts als Attrappe.
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { default: FlagWindow } = await import("./FlagWindow.svelte");
const { default: TransposeDialog } = await import("./TransposeDialog.svelte");
const { ui, anyDialogOpen } = await import("./uiState.svelte");
const { project } = await import("../store/project.svelte");
const { setLocale } = await import("../i18n/locale.svelte");
const { flagWindowFor } = await import("./timelineMarks");

const C: Key = { tonic: "C", scale: "major" };
const G: Key = { tonic: "G", scale: "major" };
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Anker des Fensters (im Server-Rendern nur „vorhanden“). */
const anchor = {} as HTMLElement;
const props = { anchor, onclose: () => {} };
const keyWin = (itemId: string, tonic: string, mode: "reinterpret" | "transpose" = "reinterpret") => ({ ...flagWindowFor(itemId, { tonic, scale: "major" }, { num: 4, den: 4 }, "key"), mode });
const meterWin = (itemId: string, meter: Meter) => flagWindowFor(itemId, C, meter, "meter");
const flagHtml = () => render(FlagWindow, { props }).body;

function loadKeys() {
  project.load({
    ...project.toData(),
    key: C,
    meter: { num: 4, den: 4 },
    items: [
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "b", chord: makeChord("F", "maj"), beats: 4 },
      { id: "c", chord: makeChord("D", "maj"), beats: 4, key: G },
    ],
  });
}

function loadMeters() {
  project.load({
    ...project.toData(),
    key: C,
    meter: { num: 4, den: 4 },
    items: [
      { id: "a", chord: makeChord("C", "maj"), beats: 4 },
      { id: "b", chord: makeChord("F", "maj"), beats: 2 },
      { id: "c", chord: makeChord("G", "maj"), beats: 1.5, meter: { num: 7, den: 8 } },
      { id: "d", chord: makeChord("A", "m"), beats: 3.5 },
    ],
  });
}

beforeEach(() => {
  setLocale("de");
  loadKeys();
  ui.keyDialog = null;
});

describe("Fähnchen-Fenster: Fenster in der App, kein Dialog", () => {
  it("geschlossen, anderes Fenster bzw. ohne Anker: nichts", () => {
    expect(flagHtml()).not.toContain("popover");
    ui.keyDialog = { kind: "transpose", semis: 2 };
    expect(flagHtml()).not.toContain("popover");
    ui.keyDialog = keyWin("c", "A");
    expect(render(FlagWindow, { props: { anchor: undefined, onclose: () => {} } }).body).not.toContain("popover");
  });

  it("macht die App nicht inert (zählt als Fenster des gemeinsamen Bauteils, nicht in anyDialogOpen)", () => {
    ui.keyDialog = keyWin("c", "A");
    expect(anyDialogOpen()).toBe(false);
    ui.keyDialog = { kind: "transpose", semis: 2 };
    expect(anyDialogOpen()).toBe(false);
    const html = render(FlagWindow, { props }).body + render(TransposeDialog, { props }).body;
    expect(html).not.toContain("aria-modal");
  });

  it("Reiter Tonart und Taktart; der gewählte ist gedrückt", () => {
    ui.keyDialog = keyWin("c", "A");
    let html = render(FlagWindow, { props }).body;
    expect(html).toMatch(/class="popover floating[^"]*" role="dialog"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Tonart ab hier</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Taktart ab hier</);
    ui.keyDialog = meterWin("c", { num: 7, den: 8 });
    html = render(FlagWindow, { props }).body;
    expect(html).toMatch(/aria-pressed="true"[^>]*>Taktart ab hier</);
  });
});

describe("Fähnchen-Fenster: Tonart (wie „Tonart ab hier …“)", () => {
  it("zeigt Akkord, Takt und bisher geltende Tonart; Hinweis je Wirkung", () => {
    ui.keyDialog = keyWin("c", "A");
    let body = text(render(FlagWindow, { props }).body);
    expect(body).toContain("ab D (Takt 3), bisher G Dur");
    expect(body).toContain("Neu deuten");
    expect(body).toContain("Transponieren");
    expect(body).toContain("Die Akkorde bleiben");
    ui.keyDialog = keyWin("c", "A", "transpose");
    body = text(render(FlagWindow, { props }).body);
    expect(body).toContain("um 2 Halbtöne verschoben (+2)");
    ui.keyDialog = keyWin("c", "Ab", "transpose");
    expect(text(render(FlagWindow, { props }).body)).toContain("um 1 Halbton verschoben (+1)");
    ui.keyDialog = keyWin("c", "G", "transpose");
    expect(text(render(FlagWindow, { props }).body)).toContain("Die Tonart gilt hier bereits.");
  });

  it("enharmonisch gleiche Tonika beim Transponieren: Hinweis „nur Schreibweise“ statt „0 Halbtöne“", () => {
    project.load({ ...project.toData(), key: { tonic: "C#", scale: "major" }, items: [{ id: "a", chord: makeChord("C#", "maj"), beats: 4 }] });
    ui.keyDialog = keyWin("a", "Db", "transpose");
    const body = text(render(FlagWindow, { props }).body);
    expect(body).not.toContain("0 Halbtöne");
    expect(body).toContain("nur die Schreibweise");
  });

  it("„Entfernen“ nur bei einem Tonartwechsel am Akkord", () => {
    ui.keyDialog = keyWin("c", "A");
    expect(text(render(FlagWindow, { props }).body)).toContain("Entfernen");
    ui.keyDialog = keyWin("b", "A");
    expect(text(render(FlagWindow, { props }).body)).not.toContain("Entfernen");
  });

  it("Akkord nicht mehr vorhanden: Übernehmen gesperrt (Fenster bleibt schließbar)", () => {
    ui.keyDialog = keyWin("weg", "A");
    expect(render(FlagWindow, { props }).body).toMatch(/<button type="submit"[^>]*\sdisabled/);
  });
});

describe("Fähnchen-Fenster: Taktart (wie „Taktart ab hier …“)", () => {
  beforeEach(loadMeters);

  it("zeigt Akkord, Takt und bisher geltende Taktart; Gruppierung nur bei 5/8 und 7/8", () => {
    ui.keyDialog = meterWin("c", { num: 7, den: 8, groups: [3, 2, 2] });
    const body = text(render(FlagWindow, { props }).body);
    expect(body).toContain("ab G (Takt 3), bisher 7/8 (2+2+3)");
    expect(body).toContain("Gruppierung");
    expect(body).toContain("3+2+2");
    expect(body).toContain("Ab diesem Akkord gilt 7/8 (3+2+2) bis zum nächsten Taktartwechsel.");
    ui.keyDialog = meterWin("c", { num: 6, den: 8 });
    expect(text(render(FlagWindow, { props }).body)).not.toContain("Gruppierung");
  });

  it("Hinweise: unverändert, entfällt, Anfangstaktart, verkürzter Takt", () => {
    const body = (id: string, meter: Meter) => {
      ui.keyDialog = meterWin(id, meter);
      return text(render(FlagWindow, { props }).body);
    };
    expect(body("c", { num: 7, den: 8 })).toContain("Die Taktart gilt hier bereits.");
    // G beginnt bei 6 (ohne Wechsel mitten im 4/4-Takt): der Wechsel bleibt als Taktanfang
    expect(body("c", { num: 4, den: 4 })).toContain("Ab diesem Akkord gilt 4/4 bis zum nächsten Taktartwechsel.");
    // A (bei 7½) mitten im 7/8-Takt, gleiche Taktart: „Taktanfang hier“ verkürzt den Takt davor
    expect(body("d", { num: 7, den: 8 })).toContain("Mit diesem Akkord beginnt ein neuer Takt; der Takt davor wird auf 3 Achtel verkürzt.");
    // F 4 Viertel lang: G läge ohnehin auf einem Taktanfang → der Wechsel entfällt
    project.resize("b", 4);
    expect(body("c", { num: 4, den: 4 })).toContain("der Taktartwechsel entfällt");
    expect(body("a", { num: 3, den: 4 })).toContain("ändert die Anfangstaktart");
    expect(body("d", { num: 3, den: 4 })).toContain("der Takt davor wird auf 3 Achtel verkürzt");
  });

  it("„Entfernen“ nur bei einem Taktartwechsel am Akkord", () => {
    ui.keyDialog = meterWin("c", { num: 3, den: 4 });
    expect(text(render(FlagWindow, { props }).body)).toContain("Entfernen");
    ui.keyDialog = meterWin("d", { num: 3, den: 4 });
    expect(text(render(FlagWindow, { props }).body)).not.toContain("Entfernen");
  });

  it("Englisch", () => {
    setLocale("en");
    ui.keyDialog = meterWin("b", { num: 6, den: 8 });
    const body = text(render(FlagWindow, { props }).body);
    expect(body).toContain("Time signature from here");
    expect(body).toContain("from F (bar 2), currently 4/4");
    expect(body).toContain("Key from here");
  });

  it("Akkord nicht mehr vorhanden: Übernehmen gesperrt", () => {
    ui.keyDialog = meterWin("weg", { num: 3, den: 4 });
    expect(render(FlagWindow, { props }).body).toMatch(/<button type="submit"[^>]*\sdisabled/);
  });
});

describe("Fenster „Auswahl transponieren …“", () => {
  it("zeigt Halbtöne mit Vorzeichen und die Zahl der Akkorde", () => {
    project.select("a");
    project.extendSelection("b");
    ui.keyDialog = { kind: "transpose", semis: -3 };
    const body = text(render(TransposeDialog, { props }).body);
    expect(body).toContain("Auswahl transponieren");
    expect(body).toContain("2 Akkorde");
    expect(body).toContain("−3");
    expect(body).toContain("Stufen und Funktionen bleiben; die Auswahl wird ein eigener Abschnitt in A Dur.");
    setLocale("en");
    expect(text(render(TransposeDialog, { props }).body)).toContain("the selection becomes its own section in A major.");
  });

  it("ohne Auswahl: Übernehmen gesperrt", () => {
    project.select(null);
    ui.keyDialog = { kind: "transpose", semis: 2 };
    expect(render(TransposeDialog, { props }).body).toMatch(/<button type="submit"[^>]*\sdisabled/);
  });
});
