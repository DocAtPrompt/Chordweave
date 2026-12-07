import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Inspektor serverseitig gerendert (kein DOM, kein Klang): drei Spalten „Was ist das?“ · „Ändern“ · „Anschauen“,
// Stimmführung mit Grund des Festnagelns, Bass-Vorschlag, N.C. und altes Projekt.
vi.mock("../services.svelte", () => ({ isPreviewing: () => false, togglePlayItems: () => {} }));
vi.mock("./uiPreview", () => ({ previewChord: async () => {}, previewGripNotes: async () => {} }));
vi.mock("./voiceActions", () => ({ stopBassPreview: () => {} }));
vi.mock("../inputService.svelte", () => ({ inputState: { notes: [], fit: null } }));

const { default: Inspector } = await import("./Inspector.svelte");
const { project, ProjectStore } = await import("../store/project.svelte");
const { parseProject, serializeProject } = await import("../persistence/projectFile");
const { playedToSplit } = await import("../store/leading");
const { setLocale } = await import("../i18n/locale.svelte");
const { makeChord } = await import("../theory");
type Chord = import("../theory").Chord;
type Quality = import("../theory").Quality;

const ch = (s: string, extra: Partial<Chord> = {}): Chord => {
  const [r, q] = s.split(":");
  return makeChord(r, (q ?? "maj") as Quality, extra);
};
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const columns = (html: string) => [...html.matchAll(/<section class="col (\w+)/g)].map((m) => m[1]);

function loadNew(s = "C G A:m F"): void {
  project.load(new ProjectStore().toData());
  project.insertMany(s.split(" ").map((x) => ch(x)), s.split(" ").map(() => 4), "append");
  project.select(null);
}

/** Projekt einer v3-Datei (alte Stimmführung). */
function loadLegacy(): void {
  const data = new ProjectStore().toData();
  const items = [ch("C"), ch("G", { inversion: 1 }), ch("A:m")].map((chord, i) => ({ id: `i${i}`, chord, beats: 4 }));
  const { voiceLeading: _v, autoRevoice: _a, ...rest } = JSON.parse(serializeProject({ ...data, items }));
  const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: true }));
  if (!r.ok) throw new Error("ungültig");
  project.load(r.data);
}

beforeEach(() => setLocale("de"));

describe("Inspektor in drei Spalten", () => {
  it("Spalten in fester Reihenfolge mit Überschriften; vor dem Messen einspaltig", () => {
    loadNew();
    project.select(project.items[1].id);
    const { body } = render(Inspector);
    expect(columns(body)).toEqual(["what", "edit", "view"]);
    expect(body).toContain('class="grid cols-1');
    const t = text(body);
    for (const h of ["Was ist das?", "Ändern", "Anschauen", "Stimmführung"]) expect(t).toContain(h);
  });

  it("„Was ist das?“: Symbol, Stufe · Funktion, Tonart · Takt · Länge, Pattern", () => {
    loadNew();
    project.select(project.items[1].id);
    const what = text(render(Inspector).body.split('<section class="col edit')[0]);
    expect(what).toContain("G");
    expect(what).toMatch(/V · Dominante/);
    expect(what).toContain("C Dur · Takt 2 · 4 Viertel");
    expect(what).toMatch(/Pattern: .+ \(Standard\)/);
    expect(what).toContain("bearbeitet Timeline-Akkord");
    expect(what).not.toContain("Hinzufügen");
  });

  it("Entwurf ohne Auswahl: „Hinzufügen“, ohne Takt und Länge", () => {
    loadNew();
    const what = text(render(Inspector).body.split('<section class="col edit')[0]);
    expect(what).toContain("Hinzufügen");
    expect(what).not.toContain("Takt");
  });

  it("„Ändern“: Akkord und Stimmführung mit Bass (Akkordtöne + Slash), Spitzenton, Lage − / +", () => {
    loadNew();
    project.select(project.items[1].id);
    const { body } = render(Inspector);
    const edit = body.split('<section class="col edit')[1].split('<section class="col view')[0];
    const t = text(edit);
    for (const k of ["Grundton", "Typ", "Optionen", "Voicing", "Bass", "Spitzenton", "Lage"]) expect(t).toContain(k);
    expect(t).not.toContain("Umkehrung (Bass)");
    const tones = [...edit.matchAll(/<button[^>]*class="pill tone[^"]*"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(tones).toEqual(["Bass G (Grundstellung)", "Bass B (1. Umkehrung)", "Bass D (2. Umkehrung)"]);
    // sichtbar: Tonname groß, darunter die Umkehrung
    const shown = [...edit.matchAll(/<span class="tone-name[^"]*">([^<]+)<\/span><span class="tone-inv[^"]*"[^>]*>([^<]+)<\/span>/g)].map((m) => `${m[1]}|${m[2]}`);
    expect(shown).toEqual(["G|Grund", "B|1.", "D|2."]);
    expect(edit).toContain('aria-label="Anderer Bass (Slash-Akkord)"');
    expect(edit).toContain('aria-label="Lage tiefer"');
    expect(edit).toContain('aria-label="Lage höher"');
    expect(t).not.toContain("festgenagelt");
  });

  it("festgenagelt mit Grund: Bass gewählt, Spitzenton gewählt, eingespielt; sonst von Hand gesetzt", () => {
    loadNew();
    const id = project.items[1].id;
    project.select(id);
    project.setInversion(id, 1);
    expect(text(render(Inspector).body)).toContain("festgenagelt (Bass gewählt) · lösen");
    project.unpin(id);
    project.setInversion(id, 0);
    expect(text(render(Inspector).body)).toContain("festgenagelt (von Hand gesetzt) · lösen");
    project.setTop(id, 7);
    expect(text(render(Inspector).body)).toContain("festgenagelt (Spitzenton gewählt)");

    const data = new ProjectStore().toData();
    const played = playedToSplit(ch("C"), [48, 64, 67, 72], "jazzPop");
    project.load({ ...data, items: [{ id: "p", chord: played, beats: 4 }] });
    project.select("p");
    expect(text(render(Inspector).body)).toContain("festgenagelt (eingespielt)");
  });

  it("Bass-Vorschlag am gewählten Akkord mit denselben Aktionen wie das Rufzeichen-Fenster", () => {
    loadNew("C G A:m F");
    const s = project.bassSuggestions[0];
    expect(s).toBeDefined();
    project.select(project.items[s.index].id);
    const t = text(render(Inspector).body);
    expect(t).toContain("Glattere Basslinie möglich");
    for (const k of ["Bisher", "Vorschlag", "Anhören", "Übernehmen", "Ablehnen"]) expect(t).toContain(k);
    project.select(project.items[s.index === 0 ? 1 : 0].id);
    if (!project.bassSuggestions.some((x) => x.index === (s.index === 0 ? 1 : 0))) {
      expect(text(render(Inspector).body)).not.toContain("Glattere Basslinie möglich");
    }
  });

  it("„Anschauen“: Klaviatur mit Bass in eigener Farbe, darunter Noten | Gitarre | Ukulele", () => {
    loadNew();
    project.select(project.items[0].id);
    const view = render(Inspector).body.split('<section class="col view')[1];
    expect([...view.matchAll(/<rect[^>]*class="(white|black)[^"]*\bbass\b/g)]).toHaveLength(1);
    expect(view).toContain('aria-label="Taste 48 (Bass)"');
    expect(text(view)).toMatch(/Noten Gitarre Ukulele/);
  });

  it("N.C.: nur „Kein Akkord (N.C.)“, Länge und Hinweis", () => {
    loadNew("C G");
    project.insertNc(1);
    const nc = project.items.find((i) => !i.chord)!;
    project.select(nc.id);
    const { body } = render(Inspector);
    const t = text(body);
    expect(t).toContain("N.C.");
    expect(t).toContain("Kein Akkord (N.C.) · 4 Viertel");
    expect(t).toContain("Einen Akkord aus der Palette");
    expect(columns(body)).toEqual([]);
    expect(t).not.toContain("Stimmführung");
    expect(body).not.toContain("<svg viewBox");
  });

  it("altes Projekt: alte Stimmführung (Umkehrung, Lage, Bass im Akkord), ohne Spitzenton und Festnageln", () => {
    loadLegacy();
    project.select(project.items[1].id);
    const { body } = render(Inspector);
    const edit = text(body.split('<section class="col edit')[1].split('<section class="col view')[0]);
    expect(edit).toContain("Stimmführung");
    expect(edit).toContain("Umkehrung");
    expect(edit).toMatch(/Grund 1\. 2\./);
    expect(edit).toContain("Lage");
    expect(edit).toContain("wie Akkord");
    expect(edit).not.toContain("Spitzenton");
    expect(edit).not.toContain("festgenagelt");
    expect(body).not.toContain('class="pill tone');
    // keine eigene Bass-Farbe in der alten Darstellung
    expect(body).not.toMatch(/<rect[^>]*class="(white|black)[^"]*\bbass\b/);
  });

  it("englisch: Überschriften und Grund", () => {
    setLocale("en");
    loadNew();
    const id = project.items[1].id;
    project.select(id);
    project.setInversion(id, 2);
    const t = text(render(Inspector).body);
    for (const h of ["What is it?", "Change", "View", "Voice leading", "pinned (bass chosen)"]) expect(t).toContain(h);
  });
});
