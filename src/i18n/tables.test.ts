import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "./fmt";
import { lookup } from "./translate";
import { LOCALES } from "./types";
import { SCALES, SCALE_GROUPS } from "../theory/scales";
import { PALETTE_ROWS } from "../theory/palette";
import { ROUTE_KINDS } from "../theory/modulate";
import { REHARM_ORDER } from "../theory/reharm";
import { CATEGORY_ORDER, TEMPLATES } from "../library/templates";
import { GEN_ENDS, GEN_STARTS, STYLE_ORDER } from "../generator/styles";
import { CONTROLLER_ACTIONS, KNOB_TARGETS } from "../input/controller";
import { PRESET_IDS } from "../pattern/presets";
import { PLAY_MODES } from "../pattern/model";

// Tone und smplr brauchen Web Audio; für die Instrument-Registry genügen Attrappen.
vi.mock("tone", () => ({}));
vi.mock("smplr", () => ({}));
const { INSTRUMENTS, INSTRUMENT_GROUPS } = await import("../audio/instruments");

/** Alle Schlüssel, die über dynKey aus Tabellen-IDs entstehen. */
const keys: string[] = [
  ...SCALES.map((s) => `scales.${s.id}`),
  ...SCALES.map((s) => `scalesInline.${s.id}`),
  ...SCALE_GROUPS.map((g) => `scaleGroups.${g}`),
  ...PALETTE_ROWS.map((r) => `palette.rows.${r}`),
  ...ROUTE_KINDS.map((k) => `modulate.routes.${k}`),
  ...REHARM_ORDER.map((r) => `reharm.rules.${r}`),
  ...TEMPLATES.flatMap((t) => [`templates.${t.id}.name`, `templates.${t.id}.description`]),
  ...CATEGORY_ORDER.map((c) => `templateCategories.${c}`),
  ...PRESET_IDS.map((p) => `presets.${p}`),
  ...PLAY_MODES.map((m) => `pattern.modes.${m}`),
  ...INSTRUMENTS.map((i) => `instruments.${i.id}`),
  ...INSTRUMENT_GROUPS.map((g) => `instrumentGroups.${g}`),
  ...STYLE_ORDER.map((s) => `generator.styles.${s}`),
  ...GEN_STARTS.map((s) => `generator.start.${s}`),
  ...GEN_ENDS.map((e) => `generator.end.${e}`),
  ...CONTROLLER_ACTIONS.map((a) => `controller.actions.${a}`),
  ...KNOB_TARGETS.map((k) => `controller.knobs.${k}`),
  ...["T", "S", "D"].map((f) => `functions.${f}`),
  ...["T", "S", "D"].map((f) => `functions.inline.${f}`),
  ...Array.from({ length: 11 }, (_, i) => `intervals.${i + 1}`),
];

describe("Tabellen haben Texte in allen Sprachen", () => {
  it.each(LOCALES)("%s", (locale) => {
    expect(keys.filter((k) => lookup(MESSAGES[locale], k) === undefined)).toEqual([]);
  });
  it("Fließtext-Namen: Deutsch gleich dem Skalennamen", () => {
    const de = MESSAGES.de;
    expect(SCALES.filter((s) => lookup(de, `scalesInline.${s.id}`) !== lookup(de, `scales.${s.id}`)).map((s) => s.id)).toEqual([]);
    expect(["T", "S", "D"].filter((f) => lookup(de, `functions.inline.${f}`) !== lookup(de, `functions.${f}`))).toEqual([]);
  });
  it("jede Skala liegt in einer bekannten Gruppe", () => {
    expect(SCALES.filter((s) => !SCALE_GROUPS.includes(s.group)).map((s) => s.id)).toEqual([]);
  });
});
