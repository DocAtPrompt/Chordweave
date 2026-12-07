// Fenster der Timeline (Projekt „client“): das Fähnchen-Fenster zählt als Fenster des gemeinsamen Bauteils (sperrt die
// Menüleiste der Desktop-App, macht die App nicht inert) und schließt, wenn sich die Folge ändert – nicht bei Eingaben
// im Fenster oder einer anderen Auswahl.
import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { makeChord } from "../theory";
import { ProjectStore } from "../store/project.svelte";
import { countOpenPopover } from "./popoverCount.svelte";
import { flagWindowFor } from "./timelineMarks";
import { closeOnSequenceChange } from "./timelineWindows.svelte";
import { anyDialogOpen, popoverOpen, ui } from "./uiState.svelte";

function setup() {
  const project = new ProjectStore();
  project.voiceLeading = "off";
  for (const r of ["C", "F", "G"]) project.append(makeChord(r, "maj"));
  let closed = 0;
  const stop = $effect.root(() => {
    countOpenPopover(() => !!ui.keyDialog);
    closeOnSequenceChange(() => project.items, () => !!ui.keyDialog, () => {
      closed++;
      ui.keyDialog = null;
    });
  });
  flushSync();
  return { project, stop, closed: () => closed };
}

describe("Fähnchen-Fenster an der Timeline", () => {
  it("zählt beim Öffnen und Schließen; die App bleibt bedienbar", () => {
    const { project, stop } = setup();
    const start = ui.popovers;
    ui.keyDialog = flagWindowFor(project.items[1].id, project.key, project.meter, "key");
    flushSync();
    expect(ui.popovers).toBe(start + 1);
    expect(popoverOpen()).toBe(true);
    expect(anyDialogOpen()).toBe(false);
    ui.keyDialog = null;
    flushSync();
    expect(ui.popovers).toBe(start);
    stop();
  });

  it("schließt bei geänderter Folge (z. B. Controller, Aufnahme, Rückgängig)", () => {
    const { project, stop, closed } = setup();
    const start = ui.popovers;
    ui.keyDialog = flagWindowFor(project.items[1].id, project.key, project.meter, "meter");
    flushSync();
    project.append(makeChord("A", "m"));
    flushSync();
    expect(closed()).toBe(1);
    expect(ui.keyDialog).toBeNull();
    expect(ui.popovers).toBe(start);
    stop();
  });

  it("bleibt offen bei Eingaben im Fenster und anderer Auswahl", () => {
    const { project, stop, closed } = setup();
    ui.keyDialog = flagWindowFor(project.items[1].id, project.key, project.meter, "key");
    flushSync();
    if (ui.keyDialog?.kind === "flag") {
      ui.keyDialog.tonic = "A";
      ui.keyDialog.mode = "transpose";
      ui.keyDialog.tab = "meter";
      ui.keyDialog.meter = { num: 7, den: 8 };
    }
    project.select(project.items[2].id);
    flushSync();
    expect(closed()).toBe(0);
    expect(ui.keyDialog?.kind).toBe("flag");
    ui.keyDialog = null;
    flushSync();
    stop();
  });

  it("Übernehmen ändert die Folge: das Fenster ist danach zu, die Folge hat den Wechsel", () => {
    const { project, stop } = setup();
    const id = project.items[1].id;
    ui.keyDialog = flagWindowFor(id, project.key, project.meter, "key");
    flushSync();
    project.setKeyChange(id, { tonic: "G", scale: "major" }, "reinterpret");
    flushSync();
    expect(ui.keyDialog).toBeNull();
    expect(project.items[1].key).toEqual({ tonic: "G", scale: "major" });
    stop();
  });

  it("ein beim Einhängen noch gesetztes Fenster (Timeline neu eingehängt, ohne Anker) wird geschlossen", () => {
    const project = new ProjectStore();
    project.append(makeChord("C", "maj"));
    ui.keyDialog = { kind: "transpose", semis: 2 };
    const stop = $effect.root(() => {
      closeOnSequenceChange(() => project.items, () => !!ui.keyDialog, () => (ui.keyDialog = null));
    });
    flushSync();
    expect(ui.keyDialog).toBeNull();
    stop();
  });
});
