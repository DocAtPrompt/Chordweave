import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { makeChord, type Chord, type Quality } from "../theory";
import { parseProject, serializeProject } from "../persistence/projectFile";

// Dialoge der Stimmführung serverseitig gerendert (kein DOM); Dienste und Toasts als Attrappen.
const h = vi.hoisted(() => ({ toasts: [] as string[], previewing: null as string | null, stopped: 0, preview: { id: null as string | null } }));
vi.mock("../services.svelte", () => ({
  exportBusy: () => false,
  inputLock: { recording: false },
  isPreviewing: (id: string) => h.previewing === id,
  stopTemplatePreview: () => {
    h.stopped++;
    h.preview.id = null;
  },
  templatePreview: h.preview,
  togglePlayItems: () => {},
}));
vi.mock("./toast.svelte", () => ({ showToast: (text: string) => h.toasts.push(text) }));

const { default: MigrationDialog } = await import("./MigrationDialog.svelte");
const { default: RevoiceDialog } = await import("./RevoiceDialog.svelte");
const { ui, anyDialogOpen, migrationOpen } = await import("./uiState.svelte");
const { closeMigration, openMigration, openRevoice, stopBassPreview } = await import("./voiceActions");
const { project, ProjectStore } = await import("../store/project.svelte");
const { setLocale } = await import("../i18n/locale.svelte");

const ch = (t: string, extra: Partial<Chord> = {}): Chord => {
  const [r, q] = t.split(":");
  return makeChord(r, (q ?? "maj") as Quality, extra);
};
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Anhören-Knöpfe des Dialogs: Beschriftung und Symbol (▶ = play, ■ = square; Stil „Studio“, Lucide). */
const listenButtons = (html: string) =>
  [...html.matchAll(/<button[^>]*class="listen[^"]*"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => ({
    label: text(m[1]).trim(),
    icon: /<rect\b/.test(m[1]) ? "■" : /<path\b/.test(m[1]) ? "▶" : "",
  }));

/** Projekt einer v3-Datei (alte Stimmführung) mit Umkehrungen der alten Automatik. */
function loadLegacy(auto = true): void {
  const data = new ProjectStore().toData();
  const items = [ch("C"), ch("G", { inversion: 1 }), ch("A:m")].map((chord, i) => ({ id: `i${i}`, chord, beats: 4 }));
  const { voiceLeading: _v, autoRevoice: _a, ...rest } = JSON.parse(serializeProject({ ...data, items }));
  const r = parseProject(JSON.stringify({ ...rest, version: 3, autoVoiceLead: auto }));
  if (!r.ok) throw new Error("ungültig");
  project.load(r.data);
}

function loadNew(s = "C G A:m F"): void {
  project.load(new ProjectStore().toData());
  if (s) project.insertMany(s.split(" ").map((t) => ch(t)), s.split(" ").map(() => 4), "append");
  project.select(null);
}

beforeEach(() => {
  setLocale("de");
  ui.revoiceOpen = false;
  ui.migrateOpen = false;
  h.toasts = [];
  h.previewing = null;
});

describe("Rückfrage beim Öffnen alter Projekte", () => {
  it("neues Projekt: keine Rückfrage", () => {
    loadNew();
    expect(migrationOpen()).toBe(false);
    expect(text(render(MigrationDialog).body)).not.toContain("Neue Stimmführung");
  });

  it("altes Projekt geladen (Datei oder Autosave): Rückfrage mit Erklärung, Stil danach, beide Antworten", () => {
    loadLegacy();
    expect(migrationOpen()).toBe(true);
    expect(anyDialogOpen()).toBe(true);
    const body = text(render(MigrationDialog).body);
    expect(body).toContain("Neue Stimmführung");
    expect(body).toContain("klingt wie bisher");
    expect(body).toContain("Stil danach: Jazz/Pop.");
    expect(body).toContain("Umstellen und neu führen");
    expect(body).toContain("So lassen");
    loadLegacy(false);
    // „Aus“ führt nicht neu: eigener Text, Knopf nur „Umstellen“
    const off = text(render(MigrationDialog).body);
    expect(off).toContain("Stil danach: Aus – Lagen und Anordnungen bleiben, wie sie sind; nur der Bass kommt als eigene Stimme darunter.");
    expect(off).toContain("Umstellen?");
    expect(off).not.toContain("neu führen");
  });

  it("„So lassen“: alte Darstellung bleibt, keine Rückfrage bis zum nächsten Öffnen; Aktion der Kopfleiste öffnet sie wieder", () => {
    loadLegacy();
    closeMigration(false);
    expect([project.legacyVoicing, migrationOpen()]).toEqual([true, false]);
    openMigration();
    expect(migrationOpen()).toBe(true);
    closeMigration(false);
    expect(migrationOpen()).toBe(false);
    loadLegacy();
    expect(migrationOpen()).toBe(true);
  });

  it("„Umstellen und neu führen“: Umkehrungen auf Grund, neue Darstellung; Rückgängig stellt den alten Stand her ohne neue Rückfrage", () => {
    loadLegacy();
    const before = JSON.stringify(project.items);
    closeMigration(true);
    expect(project.legacyVoicing).toBe(false);
    expect(project.items.every((i) => i.chord!.split && i.chord!.inversion === 0)).toBe(true);
    expect(migrationOpen()).toBe(false);
    expect(render(MigrationDialog).body).not.toContain("alertdialog");
    project.undo();
    expect(project.legacyVoicing).toBe(true);
    expect(JSON.stringify(project.items)).toBe(before);
    expect(migrationOpen()).toBe(false);
  });

  it("während der Aufnahme: Umstellen gesperrt (Hinweis), die Rückfrage bleibt", () => {
    loadLegacy();
    project.keyLocked = true;
    closeMigration(true);
    expect(project.legacyVoicing).toBe(true);
    expect(migrationOpen()).toBe(true);
    expect(h.toasts).toContain("Während der Aufnahme nicht möglich");
    project.keyLocked = false;
  });
});

describe("Dialog „Neu führen“", () => {
  it("Kopf, Bereich, Kennzahlen bisher/neu, Anhören, Häkchen, Übernehmen", () => {
    loadNew("C G A:m F");
    // ein Akkord springt aus der Lage → „Neu führen“ hat etwas zu tun
    project.setOctave(project.items[2].id, 6);
    project.unpin(project.items[2].id);
    project.setOctave(project.items[0].id, 3);
    openRevoice();
    expect(ui.revoiceOpen).toBe(true);
    const body = text(render(RevoiceDialog).body);
    expect(body).toContain("Neu führen · Jazz/Pop");
    expect(body).toContain("Ganze Folge: 4 Akkorde, davon 1 festgenagelt");
    expect(body).toContain("Bewegung (Halbtöne je Wechsel)");
    expect(body).toContain("Sprünge der Oberstimme");
    expect(body).toContain("Regelverstöße");
    expect(listenButtons(render(RevoiceDialog).body)).toEqual([{ label: "Bisher", icon: "▶" }, { label: "Neu", icon: "▶" }]);
    expect(body).toContain("Festgenagelte Akkorde auch neu führen");
    const plan = project.revoicePlan(false)!;
    expect(plan.changed).toBe(true);
    expect(body).toContain(`${plan.metrics.before.violations.length}`);
  });

  it("Auswahl ab zwei Akkorden: nur dieser Bereich; nichts zu ändern → Hinweis, Übernehmen gesperrt", () => {
    loadNew("C G A:m F");
    project.select(project.items[1].id);
    project.extendSelection(project.items[2].id);
    ui.revoiceOpen = true;
    const html = render(RevoiceDialog).body;
    expect(text(html)).toContain("Auswahl: 2 Akkorde, davon 0 festgenagelt");
    expect(text(html)).toContain("nichts zu ändern");
    expect(html).toMatch(/<button[^>]*class="primary[^"]*"[^>]*disabled/);
  });

  it("▶ zeigt beim Anhören „beenden“; EN-Texte", () => {
    loadNew("C G A:m F");
    ui.revoiceOpen = true;
    h.previewing = "revoice:after";
    expect(listenButtons(render(RevoiceDialog).body)).toEqual([{ label: "Bisher", icon: "▶" }, { label: "Anhören beenden", icon: "■" }]);
    let body: string;
    setLocale("en");
    h.previewing = null;
    body = text(render(RevoiceDialog).body);
    expect(body).toContain("Re-voice · Jazz/Pop");
    expect(listenButtons(render(RevoiceDialog).body).map((b) => b.label)).toEqual(["Now", "New"]);
    expect(body).toContain("Whole progression: 4 chords, 0 of them pinned");
  });

  it("alte Darstellung: „Neu führen“ ohne Dialog; „Aus“/leer: kein Dialog", () => {
    loadLegacy();
    openRevoice();
    expect(ui.revoiceOpen).toBe(false);
    loadNew("");
    openRevoice();
    expect(ui.revoiceOpen).toBe(false);
    loadNew("C G");
    project.setVoiceLeading("off");
    openRevoice();
    expect(ui.revoiceOpen).toBe(false);
  });
});

describe("Sperren wie die übrigen Dialoge (Quelltext)", () => {
  const raw = import.meta.glob<string>(["/src/App.svelte", "/src/desktop.svelte.ts"], { query: "?raw", import: "default", eager: true });
  it("App (inert, Escape) und Menüleiste der Desktop-App kennen „Neu führen“ und die Rückfrage", () => {
    const app = raw["/src/App.svelte"];
    expect(app).toContain("const dialogOpen = $derived(anyDialogOpen());");
    expect(app).toMatch(/if \(ui\.revoiceOpen\) \{\s*if \(e\.key === "Escape"\) closeRevoice\(\);\s*return;/);
    expect(app).toMatch(/if \(migrationOpen\(\)\) \{\s*if \(e\.key === "Escape"\) closeMigration\(false\);\s*return;/);
    expect(raw["/src/desktop.svelte.ts"]).toContain("dialog: anyDialogOpen(),");
  });
  it("anyDialogOpen umfasst alle Dialoge", () => {
    loadNew("C G");
    expect(anyDialogOpen()).toBe(false);
    ui.revoiceOpen = true;
    expect(anyDialogOpen()).toBe(true);
    ui.revoiceOpen = false;
    // „Auswahl transponieren …“ ist ein Fenster in der App (zählt in ui.popovers).
    ui.keyDialog = { kind: "transpose", semis: 2 };
    expect(anyDialogOpen()).toBe(false);
    ui.keyDialog = null;
  });
});

describe("Dialog „Neu führen“ nie unsichtbar und sperrend, Fokus nur beim Öffnen", () => {
  it("wird die Folge leer bzw. der Stil „Aus“, während der Dialog offen ist, sperrt er nicht mehr", () => {
    loadNew("C G A:m F");
    openRevoice();
    expect(anyDialogOpen()).toBe(true);
    project.setVoiceLeading("off");
    expect(anyDialogOpen()).toBe(false);
    expect(render(RevoiceDialog).body).not.toContain("role=\"dialog\"");
    project.setVoiceLeading("jazzPop");
    for (const it of [...project.items]) project.remove(it.id);
    expect(anyDialogOpen()).toBe(false);
    ui.revoiceOpen = false;
  });
  it("Fokus: beim Öffnen auf „▶ Bisher“, nicht bei jeder Neuberechnung des Plans (Quelltext)", () => {
    const src = Object.values(import.meta.glob<string>("/src/ui/RevoiceDialog.svelte", { query: "?raw", import: "default", eager: true }))[0];
    expect(src).not.toMatch(/\$effect\(\(\) => \{\s*if \(plan\)/);
    expect(src).toContain("use:focusOnOpen");
    expect(src).toContain('querySelector<HTMLElement>("button.listen")');
  });
});

describe("Anhören des Bass-Vorschlags endet mit dem Fenster", () => {
  it("stopBassPreview beendet nur eine Bass-Vorschau", () => {
    h.stopped = 0;
    h.preview.id = "revoice:after";
    stopBassPreview();
    expect(h.stopped).toBe(0);
    h.preview.id = "bass:1:i1@C|maj||/0>G|maj||/7>A|m||/9";
    stopBassPreview();
    expect(h.stopped).toBe(1);
  });
  it("Timeline: jedes Schließen des Fensters (Escape, Klick daneben, Übernehmen, Ablehnen, Folge geändert) läuft über closeBassPop, das die Vorschau beendet (Quelltext)", () => {
    const src = Object.values(import.meta.glob<string>("/src/ui/Timeline.svelte", { query: "?raw", import: "default", eager: true }))[0];
    const close = src.slice(src.indexOf("function closeBassPop"), src.indexOf("}", src.indexOf("function closeBassPop")));
    expect(close).toContain("stopBassPreview()");
    // außer in closeBassPop wird das Fenster nirgends direkt geschlossen
    expect(src.split("bassPop = null").length - 1).toBe(1);
  });
});
