import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";

// Reiter „Melodie“ serverseitig gerendert (kein DOM, kein Klang): Ansicht A (Tonart-Hinweis mit „andere ▾“ und „gilt
// für“, fünf Varianten-Karten) und Ansicht B (ein Element: nur die Alternativen).
vi.mock("../services.svelte", () => ({
  exportState: { rendering: false }, isPreviewing: () => false, stopTemplatePreview: () => {}, togglePlayItems: () => {},
}));

const { default: MelodyPanel } = await import("./MelodyPanel.svelte");
const { project, defaultProjectData } = await import("../store/project.svelte");
const { TEST_MELODIES, parseMelody } = await import("../testing/melodies");
const { distributeNotes } = await import("../store/melody");
const { makeChord } = await import("../theory");

function load(key = { tonic: "C", scale: "major" }) {
  const m = TEST_MELODIES.find((x) => x.id === "07-pophook")!;
  const items = distributeNotes(Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 })), parseMelody(m.text, m.meter));
  project.load({ ...defaultProjectData(), key, items });
}

describe("Reiter „Melodie“", () => {
  it("ohne Melodie: Hinweis auf Aufnahme bzw. Schritt-Eingabe", () => {
    project.load(defaultProjectData());
    expect(render(MelodyPanel).body).toContain("Noch keine Melodie");
  });

  it("Ansicht A: Tonart-Hinweis, Bereich und die fünf Varianten-Karten mit Charakter in der Reihenfolge des Reiters", () => {
    load();
    const { body } = render(MelodyPanel);
    expect(body).toMatch(/Die Melodie klingt nach <strong[^>]*>A Moll<\/strong>/);
    expect(body).toContain("(eingestellt: C Dur)");
    expect(body).toContain("A Moll übernehmen");
    expect(body).toContain("Harmonisieren: ganze Melodie (Takt 1–8)");
    const names = [...body.matchAll(/<strong[^>]*>([^<]+)<\/strong><span class="desc[^"]*">([^<]+)</g)].map((m) => [m[1], m[2]]);
    expect(names.map((n) => n[0])).toEqual(["Schlicht", "Farbig", "Rockig", "Jazzig", "Überraschend"]);
    expect(names[0][1]).toContain("Hauptstufen");
    expect(names[2][1]).toContain("♭VII");
    expect(body).not.toContain("an dieser Stelle");
    expect(body).not.toContain("Ganze Melodie harmonisieren");
  });

  it("Akkordwechsel als Umschalter Takt · ½ Takt · Zählzeit · frei (gewählt: aria-pressed)", () => {
    load();
    const { body } = render(MelodyPanel);
    const group = body.slice(body.indexOf('aria-labelledby="mel-rhythm"'));
    const pills = [...group.slice(0, group.indexOf("</div>")).matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]]);
    expect(pills).toEqual([["Takt", "true"], ["½ Takt", "false"], ["Zählzeit", "false"], ["frei", "false"]]);
  });

  it("„andere ▾“ nur mit weiteren sicheren Tonarten; ganzer Abschnitt ohne Wahl „gilt für“", () => {
    load();
    const hint = project.keyHint!;
    const { body } = render(MelodyPanel);
    expect(body.includes('aria-haspopup="dialog"')).toBe(hint.others.length > 0);
    expect(hint.partial).toBe(false);
    expect(body).toContain("gilt für den ganzen Abschnitt (Takt 1–8)");
    expect(body).not.toContain("gilt für:");
  });

  it("Ansicht A mit Bereich: „Harmonisieren: Takt x–y (Auswahl)“", () => {
    load({ tonic: "A", scale: "minor" });
    project.select(project.items[1].id);
    project.extendSelection(project.items[4].id);
    const { body } = render(MelodyPanel);
    expect(body).toContain("Harmonisieren: Takt 2–5 (Auswahl)");
    expect(body).toMatch(/<strong[^>]*>Schlicht<\/strong>/);
  });

  it("Ansicht B: ein gewähltes Element zeigt nur die Alternativen und „Ganze Melodie harmonisieren …“", () => {
    load({ tonic: "A", scale: "minor" });
    project.applyHarmonize(project.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    project.select(project.items[1].id);
    const { body } = render(MelodyPanel);
    expect(body).toContain("an dieser Stelle");
    expect(body).toContain("Ganze Melodie harmonisieren …");
    expect(body).not.toMatch(/<strong[^>]*>Schlicht<\/strong>/);
    expect(body).not.toContain("Die Melodie klingt nach");
    expect(body).not.toContain("Harmonisieren:");
  });

  it("Ansicht B ohne Melodie über dem Element: Hinweis und derselbe Knopf", () => {
    load({ tonic: "A", scale: "minor" });
    project.insertNc(project.items.length, 4);
    project.select(project.items[project.items.length - 1].id);
    const { body } = render(MelodyPanel);
    expect(body).toContain("Über diesem Element klingt keine Melodie");
    expect(body).toContain("Ganze Melodie harmonisieren …");
  });

  it("gesperrt (Aufnahme): Knöpfe der Varianten deaktiviert", () => {
    load({ tonic: "A", scale: "minor" });
    project.keyLocked = true;
    const { body } = render(MelodyPanel);
    project.keyLocked = false;
    // serverseitig läuft kein Effekt: gerechnet ist nur die erste Stufe (beim Öffnen sofort), die übrigen folgen je in
    // einer eigenen Aufgabe und haben noch keine Knöpfe
    const buttons = [...body.matchAll(/<button[^>]*aria-label="(Schlicht|Jazzig) (übernehmen|vorhören)"[^>]*>/g)].map((m) => m[0]);
    expect(buttons.length).toBe(2);
    for (const b of buttons) expect(b).toContain("disabled");
    expect(body).toContain("wird berechnet");
  });

  it("Teilbereich: Hinweis „nur für diesen Bereich“ (Rolle status)", () => {
    const m = TEST_MELODIES.find((x) => x.id === "05-jakob")!;
    const before = ["C", "F", "G", "C"].map((r, i) => ({ id: `b${i}`, chord: makeChord(r, "maj", { split: true }), beats: 4 }));
    const ncs = Array.from({ length: 8 }, (_, i) => ({ id: `nc${i}`, chord: null, beats: 4 }));
    const items = distributeNotes([...before, ...ncs, { id: "a", chord: makeChord("C", "maj", { split: true }), beats: 4 }], parseMelody(m.text, m.meter).map((n) => ({ ...n, start: n.start + 16 })));
    project.load({ ...defaultProjectData(), key: { tonic: "C", scale: "major" }, items });
    const { body } = render(MelodyPanel);
    expect(body).toContain('role="status"');
    expect(body).toMatch(/klingt nach <strong[^>]*>G Dur<\/strong>/);
    // ausdrückliche Wahl „gilt für“, vorgewählt: nur der Bereich
    expect(body).toContain("gilt für:");
    expect(body).toMatch(/aria-pressed="false"[^>]*>ganzen Abschnitt</);
    expect(body).toMatch(/aria-pressed="true"[^>]*>nur Takt 5–12</);
  });

  it("altes Projekt: nur der Hinweis auf die Umstellung", () => {
    load();
    project.load({ ...defaultProjectData(), items: JSON.parse(JSON.stringify(project.items)), legacyVoicing: true });
    const { body } = render(MelodyPanel);
    expect(body).toContain("erst umstellen");
    expect(body).not.toMatch(/<strong[^>]*>Schlicht<\/strong>/);
  });

  it("ein gewähltes N.C. mit Melodie zeigt Alternativen", () => {
    load({ tonic: "A", scale: "minor" });
    project.select(project.items[2].id);
    const { body } = render(MelodyPanel);
    expect(body).toContain("Statt N.C. an dieser Stelle");
    expect(body).toMatch(/aria-label="Durch [^"]+ ersetzen"/);
  });

  it("nur festgenagelte Akkorde im Bereich: Hinweis statt Knöpfen", () => {
    load({ tonic: "A", scale: "minor" });
    project.applyHarmonize(project.harmonizePlan({ variant: "plain", rhythm: "bar" })!);
    project.setInversion(project.items[1].id, 1);
    project.select(project.items[1].id);
    project.extendSelection(project.items[2].id);
    project.setInversion(project.items[2].id, 1);
    const { body } = render(MelodyPanel);
    expect(body).toContain("nur festgenagelte Akkorde");
    expect(body).not.toContain('aria-label="Schlicht übernehmen"');
  });
});

