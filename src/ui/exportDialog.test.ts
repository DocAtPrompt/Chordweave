import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { makeChord } from "../theory";

// Export-Dialog serverseitig gerendert (kein DOM in den Tests): Dienste, Druck und Toasts als Attrappen.
const h = vi.hoisted(() => ({
  state: {
    rangeItems: [] as {
      id: string; chord: unknown; beats: number; key?: { tonic: string; scale: string }; meter?: { num: number; den: number };
      melody?: { at: number; beats: number; pitch: number; velocity: number }[];
    }[],
  },
}));

vi.mock("../services.svelte", () => ({
  downloadMidi: () => {},
  downloadText: () => {},
  downloadWav: async () => {},
  exportItems: () => h.state.rangeItems,
  exportKey: () => ({ tonic: "C", scale: "major" }),
  exportMeter: () => ({ num: 4, den: 4 }),
  exportState: { rendering: false },
  inputLock: { recording: false },
  midiExport: () => ({ bytes: new Uint8Array(), fileName: "x.mid" }),
  recordingBusy: () => false,
}));
vi.mock("./leadsheetPrint", () => ({ openLeadsheet: async () => {} }));
vi.mock("./toast.svelte", () => ({ showToast: () => {} }));

const { default: ExportDialog } = await import("./ExportDialog.svelte");
const { ui } = await import("./uiState.svelte");
const { project } = await import("../store/project.svelte");
const { t } = await import("../i18n/locale.svelte");

const C = makeChord("C", "maj");

/** Knöpfe des Text-Bereichs (nach der Legende „Text“) mit ihrem Sperrzustand. */
function textButtons(html: string): { label: string; disabled: boolean }[] {
  const at = html.indexOf(`>${t("export.text.legend")}</legend>`);
  expect(at).toBeGreaterThan(0);
  const section = html.slice(at);
  return [...section.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map((m) => ({
    label: m[2].trim(),
    disabled: /\sdisabled(?=[\s=>]|$)/.test(m[1]),
  }));
}

beforeEach(() => {
  ui.exportOpen = true;
  project.load({ ...project.toData(), items: [{ id: "a", chord: C, beats: 4 }] });
});

describe("Export-Dialog – Text", () => {
  it("leerer Bereich: Kopieren und Speichern gesperrt, Hinweis „Nichts zu exportieren“", () => {
    h.state.rangeItems = [];
    const { body } = render(ExportDialog);
    expect(textButtons(body)).toEqual([
      { label: t("export.text.copy"), disabled: true },
      { label: t("export.text.save"), disabled: true },
    ]);
    expect(body).toContain(t("export.nothing"));
  });

  it("Akkorde im Bereich: beide Knöpfe aktiv, kein Hinweis", () => {
    h.state.rangeItems = [{ id: "a", chord: C, beats: 4 }];
    const { body } = render(ExportDialog);
    expect(textButtons(body)).toEqual([
      { label: t("export.text.copy"), disabled: false },
      { label: t("export.text.save"), disabled: false },
    ]);
    expect(body).not.toContain(t("export.nothing"));
  });

  it("Vorschau mit Tonartwechsel: Hinweis-Zeile in der Sprache der Oberfläche", () => {
    h.state.rangeItems = [
      { id: "a", chord: C, beats: 4 },
      { id: "b", chord: makeChord("D", "7"), beats: 4, key: { tonic: "G", scale: "major" } },
    ];
    const { body } = render(ExportDialog);
    const g = t("key.name", { tonic: "G", mode: t("keyMode.major") });
    expect(body).toContain(t("keyChanges.mark", { key: g }));
  });

  it("Vorschau mit Taktartwechsel: Hinweiszeile „7/8 (2+2+3)“, Anfangstaktart vorn", () => {
    h.state.rangeItems = [
      { id: "a", chord: C, beats: 4 },
      { id: "b", chord: makeChord("D", "7"), beats: 3.5, meter: { num: 7, den: 8 } },
    ];
    const { body } = render(ExportDialog);
    expect(body).toContain("4/4\n| C |\n7/8 (2+2+3)\n| D7 |");
  });
});

describe("Export-Dialog – Leadsheet-Art", () => {
  /** Optionen der Leadsheet-Art mit Auswahl (Wert, ausgewählt). */
  function notationOptions(html: string): [string, boolean][] {
    const at = html.indexOf(`>${t("export.leadsheet.legend")}</legend>`);
    const section = html.slice(at, html.indexOf("</select>", at));
    return [...section.matchAll(/<option([^>]*)>/g)].map((m) => [/value="([^"]*)"/.exec(m[1])![1], /\sselected/.test(m[1])]);
  }

  it("Bereich mit Melodie: „mit Melodie“ zuerst und vorgewählt", () => {
    h.state.rangeItems = [{ id: "a", chord: C, beats: 4, melody: [{ at: 0, beats: 1, pitch: 72, velocity: 100 }] }];
    const { body } = render(ExportDialog);
    expect(notationOptions(body)).toEqual([["melody", true], ["slashes", false], ["voicings", false]]);
    expect(body).toContain(t("export.leadsheet.notations.melody"));
  });

  it("Bereich ohne Melodie: nur Schrägstriche und Voicings", () => {
    h.state.rangeItems = [{ id: "a", chord: C, beats: 4 }];
    const { body } = render(ExportDialog);
    expect(notationOptions(body)).toEqual([["slashes", true], ["voicings", false]]);
  });
});
