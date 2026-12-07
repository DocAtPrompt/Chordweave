import { describe, expect, it } from "vitest";

// Prüfliste: jedes Bedienelement der früheren Kopfleiste und Eingabe-Leiste hat einen neuen Ort.
// Die Tabelle steht in `src/ui/pruefliste-kopf-eingabe.md`.
const doc = Object.values(
  import.meta.glob<string>("/src/ui/pruefliste-kopf-eingabe.md", { query: "?raw", import: "default", eager: true }),
)[0];
const sources = import.meta.glob<string>("/src/ui/*.svelte", { query: "?raw", import: "default", eager: true });
const source = (file: string) => sources[`/src/ui/${file}`];

interface Row {
  area: string;
  element: string;
  id: string;
  places: string[];
}

function rows(): Row[] {
  return doc
    .split("\n")
    .filter((l) => /^\| (Kopfleiste|Eingabe-Leiste|⚙) \|/.test(l))
    .map((l) => {
      const cells = l.split("|").slice(1, -1).map((c) => c.trim());
      return { area: cells[0], element: cells[1], id: cells[2].replace(/^`|`$/g, ""), places: cells[3].split(",").map((p) => p.trim()) };
    });
}

/**
 * Kennungen der Bedienelemente der früheren `Header.svelte` und `InputBar.svelte` – fest aufgezählt,
 * damit die Prüfliste nicht still Zeilen verliert.
 */
const OLD_HEADER = [
  '"header.projectName"', '"header.unsaved"', "newProject", "openProject", '"header.save"', '"header.saveAs"', '"header.export"',
  '"header.library"', '"header.tonic"', '"header.scale"', "setSectionMeter", '"header.sevenths"', '"header.sound"',
  '"header.soundLoading"', '"header.mute"', '"melodyOut.sound"', '"melodyOut.volume"', '"melodyOut.mute"', '"melodyOut.chordsMute"',
  '"header.connectMidi"', '"header.midiUnsupported"', '"header.midiInsecure"', '"header.midiDenied"', '"header.midiUnavailable"',
  '"header.midiOutput"', '"header.midiChannel"', '"melodyOut.channel"', '"header.noPort"', '"header.midiMute"', "showBar",
  "header.voiceLeadingHints", '"header.autoRevoice"', "openRevoice", '"header.autoVoiceLead"', '"header.legacyVoicing"',
  "openMigration", '"common.undo"', '"common.redo"', '"settings.language"', '"settings.theme"', "<ViewMenu",
];
const OLD_INPUT_BAR = [
  "detectionText", "analysis.roman", '"input.alternatives"', '"input.lastDetectedTitle"', '"input.playHint"', "fitText",
  "inputState.hint", '"input.take"', '"input.assignHint"', '"input.pickHint"', "cancelControllerLearn", "cancelChordPick",
  "openControllerDialog", '"input.pattern"', "toggleRecordOf", "stopRecording", '"input.recPosition"', "setGrid",
  '"melodyInput.recPosition"', "setMelodyGrid", "setStepEntry", "setStepLength", "setStepDotted",
  "stepRest", "stepBack", "setMonitor", "selectInput", "setThru", '"input.midiIdle"', '"input.midiUnsupported"', '"input.thruEcho"',
  '"input.thruNoOutput"', "setClockMode", "setClockSource", "clockText", '"input.inversionKeyTitle"', "hideBar", "input.recStatus",
];

describe("Prüfliste Kopfleiste und Eingabe-Leiste → neuer Ort", () => {
  it("die Tabelle ist lesbar und nennt nur vorhandene Dateien", () => {
    const list = rows();
    expect(list.length).toBeGreaterThan(70);
    for (const r of list) for (const p of r.places) expect(source(p), `${r.element}: ${p}`).toBeTypeOf("string");
  });

  it("jede Kennung steht in jeder genannten neuen Datei", () => {
    const missing = rows().flatMap((r) => r.places.filter((p) => !source(p)?.includes(r.id)).map((p) => `${r.element} (${r.id}) → ${p}`));
    expect(missing).toEqual([]);
  });

  it("jedes Element der früheren Kopfleiste und Eingabe-Leiste hat eine Zeile", () => {
    const list = rows();
    const header = new Set(list.filter((r) => r.area === "Kopfleiste").map((r) => r.id));
    const bar = new Set(list.filter((r) => r.area === "Eingabe-Leiste").map((r) => r.id));
    expect(OLD_HEADER.filter((id) => !header.has(id))).toEqual([]);
    expect(OLD_INPUT_BAR.filter((id) => !bar.has(id))).toEqual([]);
  });

  it("die Einträge des ⚙-Popovers stehen in der Tabelle", () => {
    expect(rows().filter((r) => r.area === "⚙").map((r) => r.id)).toContain('"about.open"');
  });

  it("die Eingabe-Leiste ist aufgelöst", () => {
    expect(source("InputBar.svelte")).toBeUndefined();
    expect(source("Workbench.svelte")).not.toContain("InputBar");
  });
});
